'use client';

import type { LinkPreview, Message as MessageData } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { IconCornerDownRight, IconPin } from '@tabler/icons-react';
import { memo, use } from 'react';

import { Composer } from '@/components/composer/composer';
import { useOpenProfile } from '@/components/open-profile';
import { IssueCard } from '@/features/issues/components/issue-card';
import { parseIssueCard } from '@/features/issues/lib/issue-card';
import {
  useEditMessage,
  useRemoveLinkPreview,
} from '@/services/messages/hooks';

import { OpenThread } from '../../context/thread';
import { FORMER_MEMBER } from '../../hooks/use-authors';
import {
  type Author,
  Message,
  MessageAuthor,
  MessageAvatar,
  MessageContent,
  MessageHeader,
  MessageTime,
  timeFormat,
} from './message';
import { MessageActions } from './message-actions';
import { MessageFiles } from './message-files';
import { MessageLinkPreview } from './message-link-preview';
import { MessageMarkdown } from './message-markdown';
import { MessageReactions } from './message-reactions';

function MessagePreview({
  messageId,
  preview,
  canRemove,
}: {
  messageId: string;
  preview: LinkPreview;
  canRemove: boolean;
}) {
  const remove = useRemoveLinkPreview();

  return (
    <MessageLinkPreview
      preview={preview}
      onRemove={canRemove ? () => remove.mutate({ messageId }) : undefined}
    />
  );
}

/** Under a root that has replies: opens its thread. */
function ThreadLine({
  rootId,
  count,
  lastReplyAt,
}: {
  rootId: string;
  count: number;
  lastReplyAt: Date | null;
}) {
  const openThread = use(OpenThread);
  const label = count === 1 ? '1 reply' : `${count} replies`;

  return (
    <Button
      size="xs"
      variant="outline"
      type="button"
      data-thread-line={rootId}
      disabled={!openThread}
      aria-label={`${label}. Open thread`}
      className="h-6 rounded-sm px-1.5 outline-none pointer-coarse:min-h-11"
      onClick={() => openThread?.(rootId)}
    >
      <span className="text-link text-[13px] font-medium">{label}</span>
      {lastReplyAt && (
        <span className="text-muted-foreground text-xs">
          Last reply <MessageTime date={lastReplyAt} className="text-xs" />
        </span>
      )}
    </Button>
  );
}

/** Above a reply that was also sent to the channel: opens the thread it belongs to. */
function RepliedLine({ rootId }: { rootId: string }) {
  const openThread = use(OpenThread);

  return (
    <Button
      size="xs"
      variant="link"
      type="button"
      disabled={!openThread}
      className="h-6 rounded-sm px-1.5 outline-none pointer-coarse:min-h-11"
      onClick={() => openThread?.(rootId)}
    >
      <IconCornerDownRight data-icon="inlin-start" aria-hidden />
      Replied to a thread
    </Button>
  );
}

export const MessageRow = memo(function MessageRow({
  message,
  author,
  grouped,
  viewerId,
  canPost,
  canModerate,
  fresh,
  focused,
  editing,
  onEdit,
  onStopEditing,
  inThread,
  cardHiddenFor,
}: {
  message: MessageData;
  author: Author | null;
  grouped: boolean;
  viewerId: string | null;
  canPost: boolean;
  canModerate: boolean;
  fresh: boolean;
  focused: boolean;
  editing: boolean;
  onEdit: (messageId: string) => void;
  onStopEditing: () => void;
  inThread: boolean;
  /** An issue whose card shows as one line, as in its own thread, where the issue already shows above it. */
  cardHiddenFor?: string;
}) {
  const isAuthor = message.authorId === viewerId;
  const openProfile = useOpenProfile();
  const onOpenProfile =
    openProfile && author && author !== FORMER_MEMBER
      ? () => openProfile(message.authorId)
      : undefined;
  // An issue's card is edited and deleted through its issue, never as a message.
  const card = message.issueId ? parseIssueCard(message.body) : null;
  const cardHidden = Boolean(card) && message.issueId === cardHiddenFor;
  const mentionsViewer =
    viewerId !== null &&
    (message.mentionedUserIds.includes(viewerId) ||
      message.mentionsChannel ||
      message.mentionsHere);

  return (
    <Message
      label={`${author?.name ?? 'Loading author'}, ${timeFormat.format(message.createdAt)}`}
      createdAt={message.createdAt}
      grouped={grouped}
      highlight={mentionsViewer && !message.deletedAt}
      focused={focused}
      fresh={fresh && !isAuthor}
    >
      <MessageAvatar author={author} onOpen={onOpenProfile} />
      <MessageContent className="pb-0.5">
        <MessageHeader>
          <MessageAuthor author={author} onOpen={onOpenProfile} />
          <MessageTime date={message.createdAt} className="text-xs" />
        </MessageHeader>
        {message.deletedAt && (
          <p className="text-muted-foreground text-sm leading-[22px] italic">
            This message was deleted.
          </p>
        )}

        {!message.deletedAt && editing && (
          <EditMessage message={message} onDone={onStopEditing} />
        )}

        {!message.deletedAt && !editing && (
          <>
            {message.pinnedAt && (
              <p className="text-muted-foreground flex items-center gap-1 text-xs">
                <IconPin className="size-3.5" aria-hidden />
                Pinned
              </p>
            )}
            {message.parentId && !inThread && (
              <RepliedLine rootId={message.parentId} />
            )}
            {card && cardHidden && (
              <p className="text-muted-foreground text-sm leading-[22px]">
                Created this issue
              </p>
            )}
            {card && !cardHidden && (
              <IssueCard
                roomId={message.roomId}
                card={card}
                assigneeId={message.issueAssigneeId ?? null}
              />
            )}
            {!card && (
              <MessageMarkdown
                id={message.id}
                updatedAt={message.updatedAt}
                body={message.body}
              />
            )}
            <MessageFiles files={message.files} />
            {message.linkPreview && (
              <MessagePreview
                messageId={message.id}
                preview={message.linkPreview}
                canRemove={isAuthor && canPost}
              />
            )}
            <MessageReactions
              message={message}
              viewerId={viewerId}
              canReact={canPost}
            />
            {!inThread && message.replyCount > 0 && (
              <ThreadLine
                rootId={message.id}
                count={message.replyCount}
                lastReplyAt={message.lastReplyAt}
              />
            )}
          </>
        )}
      </MessageContent>

      {!message.deletedAt && !editing && (
        <MessageActions
          message={message}
          viewerId={viewerId}
          canPost={canPost}
          canEdit={isAuthor && !message.issueId}
          canDelete={(isAuthor || canModerate) && !message.issueId}
          canReplyInThread={!inThread && !message.parentId}
          onEdit={() => onEdit(message.id)}
        />
      )}
    </Message>
  );
});

function EditMessage({
  message,
  onDone,
}: {
  message: MessageData;
  onDone: () => void;
}) {
  const edit = useEditMessage();

  return (
    <div className="max-w-[72ch] py-1">
      <Composer
        placeholder="Edit message"
        initialMarkdown={message.body}
        mode="save"
        autoFocus
        onCancel={onDone}
        onSubmit={(body) =>
          edit.mutate({ messageId: message.id, body }, { onSuccess: onDone })
        }
      >
        {edit.isError ? (
          <p role="alert" className="text-destructive mt-1 text-xs">
            Couldn&apos;t save. {edit.error.message}
          </p>
        ) : (
          <p className="text-muted-foreground mt-1 text-xs">
            Escape to cancel, Enter to save
          </p>
        )}
      </Composer>
    </div>
  );
}
