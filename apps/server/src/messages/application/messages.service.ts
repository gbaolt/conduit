import {
  addReaction,
  canChannel,
  CATCH_UP_MESSAGES_MAX,
  type ChannelAction,
  checkChannel,
  type Message,
  MESSAGE_PAGE_DEFAULT,
  parseMentions,
  removeReaction,
  type Room,
  SAVED_MESSAGES_MAX,
  SUMMARY_MESSAGES_MAX,
  THREAD_PREVIEW_REPLIES,
  THREADS_MAX,
  type WorkspaceRole,
} from '@conduit/contract';
import { Inject, Injectable } from '@nestjs/common';

import { DmsRepository } from '@/dms/domain/dms.repository';
import { FeedRepository } from '@/feed/domain/feed.repository';
import {
  feedItemsFor,
  reactionItemFor,
  reactionKey,
} from '@/feed/domain/feed-recipients';
import { messageError } from '@/messages/domain/message-errors';
import { MessagesRepository } from '@/messages/domain/messages.repository';
import { SavedMessagesRepository } from '@/messages/domain/saved-messages.repository';
import { ThreadsRepository } from '@/messages/domain/threads.repository';
import { RoomsRepository } from '@/rooms/domain/rooms.repository';

export type MessageViewer = {
  userId: string;
  organizationId: string;
  workspaceRole: WorkspaceRole;
};

@Injectable()
export class MessagesService {
  constructor(
    @Inject(MessagesRepository) private readonly messages: MessagesRepository,
    @Inject(RoomsRepository) private readonly channels: RoomsRepository,
    @Inject(SavedMessagesRepository)
    private readonly saved: SavedMessagesRepository,
    @Inject(DmsRepository) private readonly dms: DmsRepository,
    @Inject(FeedRepository) private readonly feed: FeedRepository,
    @Inject(ThreadsRepository) private readonly threads: ThreadsRepository
  ) {}

  async list(
    viewer: MessageViewer,
    input: { roomId: string; before?: string; limit?: number }
  ) {
    await this.find(viewer, input.roomId);
    const page = await this.messages.list(input.roomId, {
      before: input.before,
      limit: input.limit ?? MESSAGE_PAGE_DEFAULT,
    });
    if (!page) {
      throw messageError('NOT_FOUND');
    }
    return page;
  }

  /** A message with its channel, or its thread's root and replies. */
  async get(viewer: MessageViewer, messageId: string) {
    const message = await this.messages.find(messageId);
    if (!message) {
      throw messageError('NOT_FOUND');
    }
    await this.find(viewer, message.roomId);
    return message;
  }

  /** A deleted root still lists its replies. */
  async listReplies(
    viewer: MessageViewer,
    input: { messageId: string; before?: string; limit?: number }
  ) {
    const root = await this.get(viewer, input.messageId);
    if (root.parentId) {
      throw messageError('NOT_FOUND');
    }
    const page = await this.messages.listReplies(root.roomId, root.id, {
      before: input.before,
      limit: input.limit ?? MESSAGE_PAGE_DEFAULT,
    });
    if (!page) {
      throw messageError('NOT_FOUND');
    }
    return page;
  }

  /**
   * What a summary reads: the channel's log, or one thread, behind the same view check as `list`.
   * A viewer who cannot read the channel gets NOT_FOUND.
   */
  async listForSummary(
    viewer: MessageViewer,
    input: { roomId: string; threadId?: string; from?: Date; to?: Date }
  ) {
    await this.find(viewer, input.roomId);
    return this.messages.listForSummary(input.roomId, {
      threadId: input.threadId,
      from: input.from,
      to: input.to,
      limit: SUMMARY_MESSAGES_MAX,
    });
  }

  /**
   * What a catch-up reads: the unread messages of every conversation the viewer is in and can still read, except
   * the muted ones, plus the messages behind their unread mentions and thread replies, muted room or not. A DM and
   * a message behind an item are `priorityIds`, which a catch-up over the prompt limit keeps first.
   */
  async listForCatchUp(viewer: MessageViewer) {
    const [channels, dms] = await Promise.all([
      this.channels.list(viewer, false),
      this.dms.list(viewer),
    ]);
    const dmRooms = await Promise.all(
      dms.map((dm) => this.channels.find(viewer, dm.id))
    );
    const readable = [...channels, ...dmRooms].filter(
      (room): room is Room =>
        room !== null &&
        room.membership !== null &&
        !checkChannel('view', viewer.workspaceRole, room)
    );

    const dmNames = new Map(
      dms.map((dm) => [
        dm.id,
        `DM with ${
          dm.members
            .filter((member) => member.userId !== viewer.userId)
            .map((member) => member.name)
            .join(', ') || 'yourself'
        }`,
      ])
    );
    const roomNames = new Map(
      readable.map((room) => [
        room.id,
        room.kind === 'dm' ? (dmNames.get(room.id) ?? 'DM') : `#${room.name}`,
      ])
    );

    const { messages, itemMessageIds } = await this.messages.listForCatchUp({
      userId: viewer.userId,
      roomIds: readable
        .filter((room) => !room.membership?.mutedAt)
        .map((room) => room.id),
      itemRoomIds: readable.map((room) => room.id),
      limit: CATCH_UP_MESSAGES_MAX,
    });
    const dmIds = new Set(
      readable.filter((room) => room.kind === 'dm').map((room) => room.id)
    );
    const priorityIds = new Set([
      ...itemMessageIds,
      ...messages.filter((m) => dmIds.has(m.roomId)).map((m) => m.id),
    ]);
    return { messages, roomNames, priorityIds };
  }

  async send(
    viewer: MessageViewer,
    input: {
      roomId: string;
      clientId: string;
      body: string;
      fileIds?: string[];
      parentId?: string;
      alsoSentToChannel?: boolean;
    }
  ) {
    const readChannel = () =>
      this.channels.findForAccess
        ? this.channels.findForAccess(viewer, input.roomId)
        : this.channels.find(viewer, input.roomId);
    const [channel, parent] = input.parentId
      ? await Promise.all([readChannel(), this.messages.find(input.parentId)])
      : [await readChannel(), null];
    if (!channel || checkChannel('view', viewer.workspaceRole, channel)) {
      throw messageError('NOT_FOUND', 'Channel not found.');
    }
    this.authorize(viewer, channel, input.parentId ? 'reply' : 'sendMessage');

    let root: Message | null = null;
    if (input.parentId) {
      root = parent;
      if (!root || root.roomId !== channel.id || root.deletedAt) {
        throw messageError('NOT_FOUND');
      }
      if (root.parentId) {
        throw messageError('REPLY_TO_REPLY');
      }
    }

    const body = input.body.trim();
    const mentions = await this.mentionsIn(viewer, channel.id, body);
    this.authorizeMentions(viewer, channel, mentions);
    const needsRecipients =
      Boolean(input.parentId) ||
      mentions.userIds.length > 0 ||
      mentions.channel ||
      mentions.here;
    const lookup = needsRecipients
      ? await this.feed.recipientLookup({
          organizationId: viewer.organizationId,
          roomId: channel.id,
          parentId: input.parentId,
          here: mentions.here,
          now: new Date(),
        })
      : null;
    return this.messages.send({
      roomId: channel.id,
      authorId: viewer.userId,
      clientId: input.clientId,
      body,
      mentions,
      fileIds: [...new Set(input.fileIds ?? [])],
      parentId: input.parentId,
      alsoSentToChannel: Boolean(input.parentId && input.alsoSentToChannel),
      items: lookup
        ? (message) =>
            feedItemsFor(message, {
              ...lookup,
              organizationId: viewer.organizationId,
              rootAuthorId: root?.authorId ?? null,
            })
        : () => [],
    });
  }

  async edit(viewer: MessageViewer, messageId: string, body: string) {
    const { message, channel } = await this.findLive(viewer, messageId);
    if (message.issueId) {
      throw messageError('FORBIDDEN', 'Edit the issue instead of its message.');
    }
    if (message.authorId !== viewer.userId) {
      throw messageError('FORBIDDEN', 'Only the author can edit a message.');
    }
    this.authorize(viewer, channel, 'post');

    const trimmed = body.trim();
    const mentions = await this.mentionsIn(viewer, channel.id, trimmed);
    this.authorizeMentions(viewer, channel, mentions);
    const lookup = await this.feed.recipientLookup({
      organizationId: viewer.organizationId,
      roomId: channel.id,
      here: mentions.here,
      now: new Date(),
    });
    return this.messages.edit(
      message.id,
      trimmed,
      mentions,
      // Thread context stays empty: an edit changes mentions, and never who a reply is for.
      feedItemsFor(
        {
          ...message,
          mentionedUserIds: mentions.userIds,
          mentionsChannel: mentions.channel,
          mentionsHere: mentions.here,
        },
        { ...lookup, organizationId: viewer.organizationId, rootAuthorId: null }
      )
    );
  }

  async delete(viewer: MessageViewer, messageId: string) {
    const message = await this.messages.find(messageId);
    if (!message) {
      throw messageError('NOT_FOUND');
    }
    const channel = await this.find(viewer, message.roomId);
    if (message.issueId) {
      throw messageError(
        'FORBIDDEN',
        'Delete the issue instead of its message.'
      );
    }
    if (message.deletedAt) {
      return;
    }
    this.authorize(
      viewer,
      channel,
      message.authorId === viewer.userId ? 'post' : 'deleteOthersMessages'
    );
    await this.messages.markDeleted(message.id);
  }

  async react(viewer: MessageViewer, messageId: string, emoji: string) {
    const { message, channel } = await this.findLive(viewer, messageId);
    this.authorize(viewer, channel, 'post');

    const item = reactionItemFor(message, {
      actorId: viewer.userId,
      emoji,
      organizationId: viewer.organizationId,
    });
    const updated = await this.messages.updateReactions(
      message.id,
      (current) => addReaction(current, emoji, viewer.userId),
      item ? { add: item } : undefined
    );
    if (!updated) {
      throw messageError('REACTION_LIMIT');
    }
    return updated;
  }

  async unreact(viewer: MessageViewer, messageId: string, emoji: string) {
    const { message, channel } = await this.findLive(viewer, messageId);
    this.authorize(viewer, channel, 'post');

    const updated = await this.messages.updateReactions(
      message.id,
      (current) => removeReaction(current, emoji, viewer.userId),
      { remove: reactionKey(message.id, viewer.userId, emoji) }
    );
    return updated ?? message;
  }

  /** Any member who can post can pin or unpin. Pinning a pinned message keeps its first pin. */
  async pin(viewer: MessageViewer, messageId: string) {
    const { message, channel } = await this.findLive(viewer, messageId);
    this.authorize(viewer, channel, 'post');
    return message.pinnedAt
      ? message
      : this.messages.setPinned(message.id, viewer.userId);
  }

  async unpin(viewer: MessageViewer, messageId: string) {
    const { message, channel } = await this.findLive(viewer, messageId);
    this.authorize(viewer, channel, 'post');
    return message.pinnedAt
      ? this.messages.setPinned(message.id, null)
      : message;
  }

  /** Only the author removes a preview from their message. */
  async removeLinkPreview(viewer: MessageViewer, messageId: string) {
    const { message, channel } = await this.findLive(viewer, messageId);
    if (message.authorId !== viewer.userId) {
      throw messageError('FORBIDDEN', 'Only the author can remove a preview.');
    }
    this.authorize(viewer, channel, 'post');

    if (!message.linkPreview) return message;
    return (await this.messages.setLinkPreview(message.id, null)) ?? message;
  }

  async listPinned(viewer: MessageViewer, roomId: string) {
    await this.find(viewer, roomId);
    return this.messages.listPinned(roomId);
  }

  /** Saving needs only read access, so an archived channel's messages can be saved. */
  async save(viewer: MessageViewer, messageId: string) {
    await this.findLive(viewer, messageId);
    await this.saved.add(viewer.userId, messageId);
  }

  async unsave(viewer: MessageViewer, messageId: string) {
    await this.saved.remove(viewer.userId, messageId);
  }

  /** Clears the saves in this workspace's conversations, the same set `listSaved` shows. */
  async clearSaved(viewer: MessageViewer) {
    await this.saved.clear(viewer.userId, await this.readableRoomIds(viewer));
  }

  /** Only messages in conversations the viewer can still read, so leaving a private channel hides its saves. */
  async listSaved(viewer: MessageViewer) {
    return this.saved.list(
      viewer.userId,
      await this.readableRoomIds(viewer),
      SAVED_MESSAGES_MAX
    );
  }

  /** Only threads in conversations the viewer can still read. */
  async listThreads(viewer: MessageViewer) {
    return this.threads.list(
      viewer.userId,
      await this.readableRoomIds(viewer),
      {
        threads: THREADS_MAX,
        replies: THREAD_PREVIEW_REPLIES,
      }
    );
  }

  private async readableRoomIds(viewer: MessageViewer) {
    const [active, archived, dms] = await Promise.all([
      this.channels.list(viewer, false),
      this.channels.list(viewer, true),
      this.dms.list(viewer),
    ]);
    return [...active, ...archived, ...dms].map((room) => room.id);
  }

  /** The body's mentions, with a user mention kept only for a member of the channel. */
  private async mentionsIn(
    viewer: MessageViewer,
    roomId: string,
    body: string
  ) {
    const { userIds, channel, here } = parseMentions(body);
    if (userIds.length === 0) {
      return { userIds, channel, here };
    }
    const members = await this.channels.listMembers(viewer, roomId);
    const inChannel = new Set(members.map((member) => member.userId));
    return {
      userIds: userIds.filter((id) => inChannel.has(id)),
      channel,
      here,
    };
  }

  /** A channel the viewer cannot see is NOT_FOUND, so private channels do not leak. */
  async find(viewer: MessageViewer, roomId: string) {
    const channel = await this.channels.find(viewer, roomId);
    if (!channel || checkChannel('view', viewer.workspaceRole, channel)) {
      throw messageError('NOT_FOUND', 'Channel not found.');
    }
    return channel;
  }

  private async findLive(
    viewer: MessageViewer,
    messageId: string
  ): Promise<{ message: Message; channel: Room }> {
    const message = await this.messages.find(messageId);
    if (!message || message.deletedAt) {
      throw messageError('NOT_FOUND');
    }
    return { message, channel: await this.find(viewer, message.roomId) };
  }

  /** @channel and @here reach everyone, so the channel can keep them to its managers and admins. */
  private authorizeMentions(
    viewer: MessageViewer,
    channel: Room,
    mentions: { channel: boolean; here: boolean }
  ) {
    if (
      (mentions.channel || mentions.here) &&
      !canChannel('mentionEveryone', viewer.workspaceRole, channel)
    ) {
      throw messageError(
        'FORBIDDEN',
        'Only channel managers and admins can use @channel and @here here.'
      );
    }
  }

  private authorize(
    viewer: MessageViewer,
    channel: Room,
    action: ChannelAction
  ) {
    const denial = checkChannel(action, viewer.workspaceRole, channel);
    if (denial === 'CHANNEL_ARCHIVED') {
      throw messageError('CHANNEL_ARCHIVED');
    }
    if (denial) {
      throw messageError('FORBIDDEN');
    }
  }
}
