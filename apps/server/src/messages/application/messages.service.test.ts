import {
  type Dm,
  type Message,
  REACTION_EMOJI_MAX,
  type Room,
  type RoomMember,
  type SavedMessage,
} from '@conduit/contract';
import { describe, expect, it, vi } from 'vitest';

import type { DmsRepository } from '@/dms/domain/dms.repository';
import type {
  FeedRepository,
  RecipientLookup,
} from '@/feed/domain/feed.repository';
import type { MessagesRepository } from '@/messages/domain/messages.repository';
import type { SavedMessagesRepository } from '@/messages/domain/saved-messages.repository';
import type { ThreadsRepository } from '@/messages/domain/threads.repository';
import type { RoomsRepository } from '@/rooms/domain/rooms.repository';

import { MessagesService, type MessageViewer } from './messages.service';

const organizationId = 'org';
const viewerOf = (
  userId: string,
  workspaceRole: MessageViewer['workspaceRole'] = 'member'
): MessageViewer => ({ userId, organizationId, workspaceRole });

const author = viewerOf('author');
const other = viewerOf('other');
const outsider = viewerOf('outsider');
const admin = viewerOf('admin', 'admin');

function channelFor(
  role: 'manager' | 'member' | null,
  overrides: Partial<Room> = {}
): Room {
  return {
    id: 'c1',
    organizationId,
    kind: 'channel',
    name: 'design',
    topic: null,
    description: null,
    visibility: 'public',
    permissions: {
      post: 'everyone',
      reply: 'everyone',
      mentionEveryone: 'everyone',
      tabs: 'everyone',
    },
    isDefault: false,
    archivedAt: null,
    memberCount: 2,
    createdById: null,
    createdAt: new Date(0),
    membership: role && {
      role,
      starredAt: null,
      sectionId: null,
      notify: null,
      mutedAt: null,
      closedAt: null,
    },
    archivedByName: null,
    ...overrides,
  };
}

/** Each viewer's own view of the channel, as `ChannelsRepository.find` returns it. */
function setup(
  views: Record<string, Room | null>,
  memberIds: string[] = [],
  lookup: Partial<RecipientLookup> = {}
) {
  const stored = new Map<string, Message>();
  const sent: Parameters<MessagesRepository['send']>[0][] = [];
  const edited: Parameters<MessagesRepository['edit']>[3][] = [];
  const reacted: Parameters<MessagesRepository['updateReactions']>[2][] = [];

  const messages = {
    find: async (id: string) => stored.get(id) ?? null,
    send: async (input) => {
      sent.push(input);
      const message = {
        id: `m${stored.size + 1}`,
        roomId: input.roomId,
        authorId: input.authorId,
        clientId: input.clientId,
        parentId: input.parentId ?? null,
        alsoSentToChannel: input.alsoSentToChannel ?? false,
        body: input.body,
        mentionedUserIds: input.mentions.userIds,
        mentionsChannel: input.mentions.channel,
        mentionsHere: input.mentions.here,
        reactions: {},
        pinnedAt: null,
        pinnedById: null,
        deletedAt: null,
      } as unknown as Message;
      stored.set(message.id, message);
      return { message, txid: '1' };
    },
    listReplies: async (_channelId, parentId, page) => {
      const replies = [...stored.values()].filter(
        (message) => message.parentId === parentId
      );
      return {
        messages: replies.slice(0, page.limit),
        hasMore: replies.length > page.limit,
      };
    },
    edit: async (id, body, _mentions, mentionItems) => {
      edited.push(mentionItems);
      const message = { ...stored.get(id)!, body, editedAt: new Date() };
      stored.set(id, message);
      return message;
    },
    markDeleted: async (id) => {
      stored.set(id, { ...stored.get(id)!, body: '', deletedAt: new Date() });
    },
    updateReactions: async (id, update, activity) => {
      reacted.push(activity);
      const message = stored.get(id)!;
      const reactions = update(message.reactions);
      if (!reactions) return null;
      const next = { ...message, reactions };
      stored.set(id, next);
      return next;
    },
    setLinkPreview: async (id, linkPreview) => {
      const next = { ...stored.get(id)!, linkPreview };
      stored.set(id, next);
      return next;
    },
    setPinned: async (id, pinnedById) => {
      const next = {
        ...stored.get(id)!,
        pinnedAt: pinnedById ? new Date() : null,
        pinnedById,
      };
      stored.set(id, next);
      return next;
    },
  } as Partial<MessagesRepository> as MessagesRepository;

  const bookmarks = new Map<string, Set<string>>();
  const saved = {
    add: async (userId, messageId) => {
      bookmarks.set(
        userId,
        (bookmarks.get(userId) ?? new Set()).add(messageId)
      );
    },
    remove: async (userId, messageId) => {
      bookmarks.get(userId)?.delete(messageId);
    },
    clear: async (userId, roomIds) => {
      for (const id of bookmarks.get(userId) ?? []) {
        if (roomIds.includes(stored.get(id)!.roomId)) {
          bookmarks.get(userId)!.delete(id);
        }
      }
    },
    list: async (userId, roomIds): Promise<SavedMessage[]> =>
      [...(bookmarks.get(userId) ?? [])]
        .map((id) => stored.get(id)!)
        .filter((message) => roomIds.includes(message.roomId))
        .map((message) => ({
          message,
          channelName: 'design',
          savedAt: new Date(0),
        })),
  } as Partial<SavedMessagesRepository> as SavedMessagesRepository;

  const channels = {
    find: async (scope: { userId: string }) => views[scope.userId] ?? null,
    list: async (scope: { userId: string }, archived: boolean) => {
      const view = views[scope.userId];
      // The real list leaves DMs out.
      return view?.kind === 'channel' && Boolean(view.archivedAt) === archived
        ? [view]
        : [];
    },
    listMembers: async () =>
      memberIds.map(
        (userId): RoomMember => ({
          userId,
          name: userId,
          email: `${userId}@example.com`,
          image: null,
          role: 'member',
          joinedAt: new Date(0),
        })
      ),
  } as Partial<RoomsRepository> as RoomsRepository;

  const dmIds: string[] = [];
  const dms = {
    list: async () => dmIds.map((id) => ({ id }) as Dm),
  } as Partial<DmsRepository> as DmsRepository;

  const recipientLookup = vi.fn(async () => ({
    memberIds,
    onlineIds: [],
    repliers: [],
    ...lookup,
  }));
  const feed = {
    recipientLookup,
  } as Partial<FeedRepository> as FeedRepository;

  return {
    dmIds,
    service: new MessagesService(
      messages,
      channels,
      saved,
      dms,
      feed,
      {} as ThreadsRepository
    ),
    stored,
    sent,
    edited,
    reacted,
    recipientLookup,
  };
}

const sendAs = (
  service: MessagesService,
  viewer: MessageViewer,
  body = 'hello'
) => service.send(viewer, { roomId: 'c1', clientId: 'k1', body });

describe('MessagesService.send', () => {
  it('stores the trimmed body for a channel member and skips recipientLookup for plain messages', async () => {
    const { service, sent, recipientLookup } = setup({
      author: channelFor('member'),
    });

    await sendAs(service, author, '  hello  \n');

    expect(sent[0]).toMatchObject({ authorId: 'author', body: 'hello' });
    expect(recipientLookup).not.toHaveBeenCalled();
  });

  it('prefers findForAccess over find when RoomsRepository provides it', async () => {
    const room = channelFor('member');
    const find = vi.fn(async () => room);
    const findForAccess = vi.fn(async () => room);
    const send = vi.fn(
      async (input: Parameters<MessagesRepository['send']>[0]) => ({
        message: {
          id: 'm1',
          roomId: input.roomId,
          authorId: input.authorId,
          clientId: input.clientId,
          parentId: input.parentId ?? null,
          alsoSentToChannel: input.alsoSentToChannel ?? false,
          body: input.body,
          mentionedUserIds: input.mentions.userIds,
          mentionsChannel: input.mentions.channel,
          mentionsHere: input.mentions.here,
          reactions: {},
          pinnedAt: null,
          pinnedById: null,
          deletedAt: null,
        } as unknown as Message,
        txid: '1',
      })
    );

    const service = new MessagesService(
      { send } as Partial<MessagesRepository> as MessagesRepository,
      { find, findForAccess } as Partial<RoomsRepository> as RoomsRepository,
      {} as SavedMessagesRepository,
      {} as DmsRepository,
      {} as FeedRepository,
      {} as ThreadsRepository
    );

    await sendAs(service, author, 'fast path');

    expect(findForAccess).toHaveBeenCalledWith(author, 'c1');
    expect(find).not.toHaveBeenCalled();
  });

  it('checks channel access before inspecting a reply parent', async () => {
    const { service, stored } = setup({
      author: channelFor('member', { visibility: 'private' }),
      outsider: channelFor(null, { visibility: 'private' }),
    });
    const { message: root } = await sendAs(service, author, 'root');
    const { message: reply } = await service.send(author, {
      roomId: 'c1',
      clientId: 'r1',
      body: 'reply',
      parentId: root.id,
    });
    expect(stored.get(reply.id)?.parentId).toBe(root.id);

    // Outsider replying to a reply in a private channel must see NOT_FOUND, never REPLY_TO_REPLY.
    await expect(
      service.send(outsider, {
        roomId: 'c1',
        clientId: 'r2',
        body: 'probe',
        parentId: reply.id,
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses a send to an archived channel', async () => {
    const { service } = setup({
      author: channelFor('member', { archivedAt: new Date() }),
    });

    await expect(sendAs(service, author)).rejects.toMatchObject({
      code: 'CHANNEL_ARCHIVED',
    });
  });

  it('refuses someone who can read a public channel but has not joined', async () => {
    const { service } = setup({ outsider: channelFor(null) });

    await expect(sendAs(service, outsider)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('hides a private channel from someone outside it', async () => {
    const { service } = setup({
      outsider: channelFor(null, { visibility: 'private' }),
    });

    await expect(sendAs(service, outsider)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('keeps a user mention only for a member of the channel', async () => {
    const { service, sent } = setup({ author: channelFor('member') }, ['linh']);

    await sendAs(service, author, '<@linh> <@ghost> <@here>');

    expect(sent[0]?.mentions).toEqual({
      userIds: ['linh'],
      channel: false,
      here: true,
    });
  });
});

describe('MessagesService Activity items', () => {
  const views = { author: channelFor('member'), other: channelFor('member') };

  it('hands the repository the mention item of a member the message names', async () => {
    const { service, sent } = setup(views, ['author', 'linh']);

    const { message } = await sendAs(service, author, '<@linh>');

    expect(sent[0]?.items(message)).toEqual([
      expect.objectContaining({
        userId: 'linh',
        kind: 'mention',
        key: `message:${message.id}`,
        actorId: 'author',
        organizationId,
      }),
    ]);
  });

  it('gives the thread root author a reply item, and an @here only the members online', async () => {
    const { service, sent } = setup(views, ['author', 'other', 'ann', 'bo'], {
      onlineIds: ['bo'],
      repliers: ['ann'],
    });
    const { message: root } = await sendAs(service, author);

    const { message } = await service.send(other, {
      roomId: 'c1',
      clientId: 'r1',
      body: '<@here>',
      parentId: root.id,
    });

    expect(
      sent[1]
        ?.items(message)
        .map((item) => [item.userId, item.kind])
        .sort()
    ).toEqual([
      ['ann', 'thread_reply'],
      ['author', 'thread_reply'],
      ['bo', 'mention'],
    ]);
  });

  it('hands an edit the mention items of the new body', async () => {
    const { service, edited } = setup(views, ['author', 'linh']);
    const { message } = await sendAs(service, author, 'hello');

    await service.edit(author, message.id, '<@linh> hello');

    expect(edited[0]).toEqual([
      expect.objectContaining({ userId: 'linh', kind: 'mention' }),
    ]);
  });

  it('writes a reaction item for the message author, and none when the author reacts', async () => {
    const { service, reacted } = setup(views);
    const { message } = await sendAs(service, author);

    await service.react(other, message.id, '👍');
    await service.react(author, message.id, '🎉');

    expect(reacted[0]).toEqual({
      add: expect.objectContaining({
        userId: 'author',
        kind: 'reaction',
        actorId: 'other',
        emoji: '👍',
        key: `reaction:${message.id}:other:👍`,
      }),
    });
    expect(reacted[1]).toBeUndefined();
  });

  it('removes the reaction item on unreact', async () => {
    const { service, reacted } = setup(views);
    const { message } = await sendAs(service, author);

    await service.unreact(other, message.id, '👍');

    expect(reacted[0]).toEqual({
      remove: `reaction:${message.id}:other:👍`,
    });
  });
});

describe('MessagesService posting permissions', () => {
  const managersOnly = (permission: keyof Room['permissions']) => ({
    permissions: { ...channelFor(null).permissions, [permission]: 'managers' },
  });
  const replyTo = (
    service: MessagesService,
    viewer: MessageViewer,
    parentId: string
  ) =>
    service.send(viewer, {
      roomId: 'c1',
      clientId: 'k2',
      body: 'reply',
      parentId,
    });

  it('lets only managers and admins start a message when posting is for managers', async () => {
    const { service, sent } = setup({
      author: channelFor('member', managersOnly('post')),
      other: channelFor('manager', managersOnly('post')),
      admin: channelFor('member', managersOnly('post')),
    });

    await expect(sendAs(service, author)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await sendAs(service, other);
    await sendAs(service, admin);
    expect(sent.map((message) => message.authorId)).toEqual(['other', 'admin']);
  });

  it('still lets a member reply when only starting a message is restricted', async () => {
    const { service, sent } = setup({
      author: channelFor('member', managersOnly('post')),
      other: channelFor('manager', managersOnly('post')),
    });
    const { message: root } = await sendAs(service, other);

    await replyTo(service, author, root.id);

    expect(sent[1]).toMatchObject({ authorId: 'author', parentId: root.id });
  });

  it('refuses a member reply when replies are for managers', async () => {
    const { service } = setup({
      author: channelFor('member', managersOnly('reply')),
      other: channelFor('manager', managersOnly('reply')),
    });
    const { message: root } = await sendAs(service, author);

    await expect(replyTo(service, author, root.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(replyTo(service, other, root.id)).resolves.toBeDefined();
  });

  it('refuses @channel and @here from a member when they are for managers, on send and edit', async () => {
    const { service } = setup({
      author: channelFor('member', managersOnly('mentionEveryone')),
      other: channelFor('manager', managersOnly('mentionEveryone')),
    });

    await expect(
      sendAs(service, author, '<@channel> hi')
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(sendAs(service, author, '<@here> hi')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    const { message } = await sendAs(service, author, 'hi');
    await expect(
      service.edit(author, message.id, '<@here> hi')
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      sendAs(service, other, '<@channel> hi')
    ).resolves.toBeDefined();
  });
});

describe('MessagesService threads', () => {
  const views = { author: channelFor('member'), other: channelFor('member') };
  const reply = (
    service: MessagesService,
    viewer: MessageViewer,
    parentId: string,
    extra: { alsoSentToChannel?: boolean } = {}
  ) =>
    service.send(viewer, {
      roomId: 'c1',
      clientId: crypto.randomUUID(),
      body: 'reply',
      parentId,
      alsoSentToChannel: extra.alsoSentToChannel,
    });

  it('stores a reply under its root', async () => {
    const { service, sent } = setup(views);
    const { message: root } = await sendAs(service, author);

    await reply(service, other, root.id);

    expect(sent[1]).toMatchObject({
      parentId: root.id,
      alsoSentToChannel: false,
    });
  });

  it('passes also-send-to-channel through for a reply and drops it without a parent', async () => {
    const { service, sent } = setup(views);
    const { message: root } = await sendAs(service, author);

    await reply(service, other, root.id, { alsoSentToChannel: true });
    await service.send(other, {
      roomId: 'c1',
      clientId: 'plain',
      body: 'hi',
      alsoSentToChannel: true,
    });

    expect(sent[1]?.alsoSentToChannel).toBe(true);
    expect(sent[2]?.alsoSentToChannel).toBe(false);
  });

  it('refuses a reply to a reply', async () => {
    const { service } = setup(views);
    const { message: root } = await sendAs(service, author);
    const { message: first } = await reply(service, other, root.id);

    await expect(reply(service, author, first.id)).rejects.toMatchObject({
      code: 'REPLY_TO_REPLY',
    });
  });

  it('refuses a reply to a deleted or missing root', async () => {
    const { service } = setup(views);
    const { message: root } = await sendAs(service, author);
    await service.delete(author, root.id);

    await expect(reply(service, other, root.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(reply(service, other, 'ghost')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses a root that belongs to another channel', async () => {
    const { service, stored } = setup(views);
    const { message: root } = await sendAs(service, author);
    stored.set(root.id, { ...root, roomId: 'c2' });

    await expect(reply(service, other, root.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses a reply from someone who cannot post in the channel', async () => {
    const { service } = setup({ ...views, outsider: channelFor(null) });
    const { message: root } = await sendAs(service, author);

    await expect(reply(service, outsider, root.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('lists the replies of a root, even a deleted one', async () => {
    const { service } = setup(views);
    const { message: root } = await sendAs(service, author);
    await reply(service, other, root.id);
    await service.delete(author, root.id);

    const page = await service.listReplies(other, { messageId: root.id });

    expect(page.messages).toHaveLength(1);
  });

  it('lists nothing for a reply, and hides a private channel from an outsider', async () => {
    const { service } = setup({
      author: channelFor('member', { visibility: 'private' }),
      other: channelFor('member', { visibility: 'private' }),
      outsider: channelFor(null, { visibility: 'private' }),
    });
    const { message: root } = await sendAs(service, author);
    const { message: first } = await reply(service, other, root.id);

    await expect(
      service.listReplies(other, { messageId: first.id })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      service.listReplies(outsider, { messageId: root.id })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.get(outsider, root.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('MessagesService in a DM', () => {
  const dm = (role: 'member' | null, overrides: Partial<Room> = {}) =>
    channelFor(role, { kind: 'dm', visibility: 'private', ...overrides });

  it('lets a DM member send, and reply in a thread', async () => {
    const { service, sent } = setup({ author: dm('member') });
    const { message: root } = await sendAs(service, author);

    await service.send(author, {
      roomId: 'c1',
      clientId: 'r1',
      body: 'reply',
      parentId: root.id,
    });

    expect(sent[1]).toMatchObject({ parentId: root.id });
  });

  it('hides a DM from everyone outside it, an admin included', async () => {
    const { service } = setup({
      author: dm('member'),
      admin: dm(null),
      outsider: dm(null),
    });
    const { message } = await sendAs(service, author);

    for (const viewer of [admin, outsider]) {
      await expect(sendAs(service, viewer)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(service.get(viewer, message.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(
        service.list(viewer, { roomId: 'c1' })
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(
        service.listReplies(viewer, { messageId: message.id })
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(
        service.react(viewer, message.id, '👍')
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(service.save(viewer, message.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    }
  });

  it("refuses to delete someone else's message, even for a workspace admin in the DM", async () => {
    const { service } = setup({ author: dm('member'), admin: dm('member') });
    const { message } = await sendAs(service, author);

    await expect(service.delete(admin, message.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(service.delete(author, message.id)).resolves.toBeUndefined();
  });
});

describe('MessagesService issue threads', () => {
  const views = {
    author: channelFor('member'),
    other: channelFor('manager'),
    admin: channelFor(null),
  };

  it('exposes the issue id when fetching its root', async () => {
    const { service, stored } = setup(views);
    const { message } = await sendAs(service, author);
    stored.set(message.id, { ...message, issueId: 'issue-1' });

    await expect(service.get(author, message.id)).resolves.toMatchObject({
      issueId: 'issue-1',
    });
  });

  it('refuses root edits and deletion for the author, manager, and admin', async () => {
    const { service, stored, edited } = setup(views);
    const { message } = await sendAs(service, author);
    stored.set(message.id, { ...message, issueId: 'issue-1' });

    for (const viewer of [author, other, admin]) {
      await expect(
        service.edit(viewer, message.id, 'changed')
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.delete(viewer, message.id)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    }
    expect(edited).toHaveLength(0);
    expect(stored.get(message.id)).toMatchObject({
      body: 'hello',
      deletedAt: null,
    });
  });

  it('keeps ordinary editing and deletion for replies to an issue', async () => {
    const { service, stored } = setup(views);
    const { message: root } = await sendAs(service, author);
    stored.set(root.id, { ...root, issueId: 'issue-1' });
    const { message: reply } = await service.send(author, {
      roomId: 'c1',
      clientId: 'reply',
      body: 'reply',
      parentId: root.id,
    });

    await expect(
      service.edit(author, reply.id, 'changed')
    ).resolves.toMatchObject({ body: 'changed' });
    await service.delete(other, reply.id);
    expect(stored.get(reply.id)?.deletedAt).toBeInstanceOf(Date);
    expect(stored.get(root.id)?.deletedAt).toBeNull();
  });

  it('still applies the channel reply permission to issue replies', async () => {
    const { service, stored, sent } = setup({
      author: channelFor('manager'),
      other: channelFor('member', {
        permissions: { ...channelFor(null).permissions, reply: 'managers' },
      }),
    });
    const { message } = await sendAs(service, author);
    stored.set(message.id, { ...message, issueId: 'issue-1' });

    await expect(
      service.send(other, {
        roomId: 'c1',
        clientId: 'reply',
        body: 'reply',
        parentId: message.id,
      })
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(sent).toHaveLength(1);
  });
});

describe('MessagesService.edit', () => {
  const views = { author: channelFor('member'), other: channelFor('manager') };

  it('lets the author edit', async () => {
    const { service } = setup(views);
    const { message } = await sendAs(service, author);

    await expect(
      service.edit(author, message.id, 'changed')
    ).resolves.toMatchObject({ body: 'changed' });
  });

  it('refuses everyone else, a channel manager included', async () => {
    const { service } = setup(views);
    const { message } = await sendAs(service, author);

    await expect(
      service.edit(other, message.id, 'changed')
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('refuses to edit a deleted message', async () => {
    const { service } = setup(views);
    const { message } = await sendAs(service, author);
    await service.delete(author, message.id);

    await expect(
      service.edit(author, message.id, 'changed')
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('MessagesService.delete', () => {
  it('lets the author delete', async () => {
    const { service, stored } = setup({ author: channelFor('member') });
    const { message } = await sendAs(service, author);

    await service.delete(author, message.id);

    expect(stored.get(message.id)).toMatchObject({ body: '' });
  });

  it('lets a channel manager delete a message from someone else', async () => {
    const { service, stored } = setup({
      author: channelFor('member'),
      other: channelFor('manager'),
    });
    const { message } = await sendAs(service, author);

    await service.delete(other, message.id);

    expect(stored.get(message.id)?.deletedAt).toBeInstanceOf(Date);
  });

  it('lets a workspace admin delete a message from someone else', async () => {
    const { service, stored } = setup({
      author: channelFor('member'),
      admin: channelFor(null),
    });
    const { message } = await sendAs(service, author);

    await service.delete(admin, message.id);

    expect(stored.get(message.id)?.deletedAt).toBeInstanceOf(Date);
  });

  it('refuses a plain member deleting a message from someone else', async () => {
    const { service } = setup({
      author: channelFor('member'),
      other: channelFor('member'),
    });
    const { message } = await sendAs(service, author);

    await expect(service.delete(other, message.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('does nothing when the message is already deleted', async () => {
    const { service } = setup({ author: channelFor('member') });
    const { message } = await sendAs(service, author);
    await service.delete(author, message.id);

    await expect(service.delete(author, message.id)).resolves.toBeUndefined();
  });
});

describe('MessagesService reactions', () => {
  const views = { author: channelFor('member'), other: channelFor('member') };

  it('adds and removes a reaction', async () => {
    const { service } = setup(views);
    const { message } = await sendAs(service, author);

    const reacted = await service.react(other, message.id, '👍');
    expect(reacted.reactions).toEqual({ '👍': ['other'] });

    const removed = await service.unreact(other, message.id, '👍');
    expect(removed.reactions).toEqual({});
  });

  it('refuses a new emoji past the cap with REACTION_LIMIT', async () => {
    const { service, stored } = setup(views);
    const { message } = await sendAs(service, author);
    stored.set(message.id, {
      ...message,
      reactions: Object.fromEntries(
        Array.from({ length: REACTION_EMOJI_MAX }, (_, i) => [`e${i}`, ['x']])
      ),
    });

    await expect(service.react(other, message.id, '🎉')).rejects.toMatchObject({
      code: 'REACTION_LIMIT',
    });
  });

  it('refuses someone who has not joined the channel', async () => {
    const { service } = setup({ ...views, outsider: channelFor(null) });
    const { message } = await sendAs(service, author);

    await expect(
      service.react(outsider, message.id, '👍')
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('refuses a reaction in an archived channel', async () => {
    const { service } = setup({
      ...views,
      other: channelFor('member', { archivedAt: new Date() }),
    });
    const { message } = await sendAs(service, author);

    await expect(service.react(other, message.id, '👍')).rejects.toMatchObject({
      code: 'CHANNEL_ARCHIVED',
    });
  });
});

describe('MessagesService pins', () => {
  const views = { author: channelFor('member'), other: channelFor('member') };

  it('lets any member who can post pin and unpin', async () => {
    const { service } = setup(views);
    const { message } = await sendAs(service, author);

    const pinned = await service.pin(other, message.id);
    expect(pinned).toMatchObject({ pinnedById: 'other' });
    expect(pinned.pinnedAt).toBeInstanceOf(Date);

    await expect(service.unpin(author, message.id)).resolves.toMatchObject({
      pinnedAt: null,
      pinnedById: null,
    });
  });

  it('keeps the first pin when a pinned message is pinned again', async () => {
    const { service } = setup(views);
    const { message } = await sendAs(service, author);
    const first = await service.pin(author, message.id);

    const again = await service.pin(other, message.id);

    expect(again.pinnedById).toBe('author');
    expect(again.pinnedAt).toEqual(first.pinnedAt);
  });

  it('refuses someone who has not joined the channel', async () => {
    const { service } = setup({ ...views, outsider: channelFor(null) });
    const { message } = await sendAs(service, author);

    await expect(service.pin(outsider, message.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});

describe('MessagesService.removeLinkPreview', () => {
  const views = { author: channelFor('member'), other: channelFor('member') };
  const linkPreview = {
    url: 'https://example.com',
    siteName: null,
    title: 'Example',
    description: null,
    image: null,
  };

  it('lets the author remove the preview', async () => {
    const { service, stored } = setup(views);
    const { message } = await sendAs(service, author);
    stored.set(message.id, { ...message, linkPreview });

    await expect(
      service.removeLinkPreview(author, message.id)
    ).resolves.toMatchObject({ linkPreview: null });
  });

  it('refuses everyone else', async () => {
    const { service, stored } = setup(views);
    const { message } = await sendAs(service, author);
    stored.set(message.id, { ...message, linkPreview });

    await expect(
      service.removeLinkPreview(other, message.id)
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('MessagesService saved messages', () => {
  it("lists a member's saves and no one else's", async () => {
    const { service } = setup({
      author: channelFor('member'),
      other: channelFor('member'),
    });
    const { message } = await sendAs(service, author);

    await service.save(other, message.id);

    expect(await service.listSaved(other)).toHaveLength(1);
    expect(await service.listSaved(author)).toHaveLength(0);
  });

  it('refuses to save a message in a private channel the viewer cannot see', async () => {
    const { service } = setup({
      author: channelFor('member', { visibility: 'private' }),
      outsider: null,
    });
    const { message } = await sendAs(service, author);

    await expect(service.save(outsider, message.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('hides a save once the viewer loses access to its channel', async () => {
    const views: Record<string, Room | null> = {
      author: channelFor('member'),
      other: channelFor('member', { visibility: 'private' }),
    };
    const { service } = setup(views);
    const { message } = await sendAs(service, author);
    await service.save(other, message.id);

    views.other = null;

    expect(await service.listSaved(other)).toHaveLength(0);
  });

  it('lists a save from a DM the viewer is in', async () => {
    const { service, dmIds } = setup({
      author: channelFor('member', { kind: 'dm', visibility: 'private' }),
    });
    const { message } = await sendAs(service, author);
    await service.save(author, message.id);
    expect(await service.listSaved(author)).toHaveLength(0);

    dmIds.push('c1');

    expect(await service.listSaved(author)).toHaveLength(1);
  });

  it('removes a save', async () => {
    const { service } = setup({ author: channelFor('member') });
    const { message } = await sendAs(service, author);
    await service.save(author, message.id);

    await service.unsave(author, message.id);

    expect(await service.listSaved(author)).toHaveLength(0);
  });

  it("clears the viewer's saves and leaves other members' alone", async () => {
    const { service } = setup({
      author: channelFor('member'),
      other: channelFor('member'),
    });
    const { message } = await sendAs(service, author);
    await service.save(author, message.id);
    await service.save(other, message.id);

    await service.clearSaved(author);

    expect(await service.listSaved(author)).toHaveLength(0);
    expect(await service.listSaved(other)).toHaveLength(1);
  });
});
