'use client';

import type { Message } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
  useMessageScrollerVisibility,
} from '@conduit/ui/components/message-scroller';
import {
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useState,
} from 'react';

import { usePendingMessages } from '@/services/messages/hooks';

import { useOnScreen } from '../../hooks/use-on-screen';
import { buildLog, dayLabel } from '../../lib/group-messages';
import type { Author } from '../message/message';
import { MessagePending } from '../message/message-pending';
import { MessageRow } from '../message/message-row';
import { ConversationTyping } from './conversation-typing';
import { NewMarker } from './new-marker';

function DayDivider({ date }: { date: Date }) {
  return (
    <div role="separator" className="flex items-center gap-3 px-5 pt-3 pb-1">
      <div className="bg-border h-px flex-1" />
      <span className="text-xs font-medium">{dayLabel(date, new Date())}</span>
      <div className="bg-border h-px flex-1" />
    </div>
  );
}

function repliesLabel(count: number) {
  if (count === 0) return 'No replies yet';
  return count === 1 ? '1 reply' : `${count} replies`;
}

function OlderFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <p className="text-muted-foreground px-5 py-2 text-xs">
      Couldn&apos;t load earlier messages.{' '}
      <Button variant="link" size="xs" onClick={onRetry}>
        Retry
      </Button>
    </p>
  );
}

function ReplyDivider({ count }: { count: number }) {
  return (
    <div role="separator" className="flex items-center gap-3 px-5 pt-3 pb-1">
      <span className="text-muted-foreground text-xs font-medium">
        {repliesLabel(count)}
      </span>
      <div className="bg-border h-px flex-1" />
    </div>
  );
}

/** Reports the newest message once the viewer has scrolled to it with the conversation on screen. */
function ReadThrough({
  newestId,
  onRead,
}: {
  newestId: string | undefined;
  onRead: ((messageId: string) => void) | undefined;
}) {
  const { visibleMessageIds } = useMessageScrollerVisibility();
  const onScreen = useOnScreen();
  const atEnd = newestId !== undefined && visibleMessageIds.includes(newestId);

  useEffect(() => {
    if (onScreen && atEnd && newestId) onRead?.(newestId);
  }, [onScreen, atEnd, newestId, onRead]);

  return null;
}

/** Loads the next older page once the oldest loaded message scrolls into view. */
function OlderPages({
  oldestId,
  enabled,
  onLoad,
}: {
  oldestId: string | undefined;
  enabled: boolean;
  onLoad: () => void;
}) {
  const { visibleMessageIds } = useMessageScrollerVisibility();
  const oldestVisible =
    oldestId !== undefined && visibleMessageIds.includes(oldestId);

  useEffect(() => {
    if (oldestVisible && enabled) onLoad();
  }, [oldestVisible, enabled, onLoad]);

  return null;
}

/**
 * Scrolls to the message a source link or permalink named. A message in an older page that is not loaded yet
 * is brought in by loading older pages until it shows up or none remain.
 */
function ScrollToTarget({
  target,
  loaded,
  canLoadOlder,
  onLoadOlder,
  onReached,
}: {
  target: string | null;
  loaded: boolean;
  canLoadOlder: boolean;
  onLoadOlder: () => void;
  onReached: (messageId: string | null) => void;
}) {
  const { scrollToMessage } = useMessageScroller();
  const loadOlder = useEffectEvent(onLoadOlder);
  const reached = useEffectEvent(onReached);

  useEffect(() => {
    if (!target) return;
    if (loaded) {
      scrollToMessage(target, {
        align: 'center',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
      });
      reached(target);
    } else if (canLoadOlder) {
      loadOlder();
    } else {
      reached(null);
    }
  }, [target, loaded, canLoadOlder, scrollToMessage]);

  return null;
}

export type LogScroller = { scrollToEnd: () => void };

/** Hands the log's scroller to the composer, which sits outside the scroller's provider. */
function ScrollerHandle({ ref }: { ref: Ref<LogScroller> }) {
  const { scrollToEnd } = useMessageScroller();
  useImperativeHandle(ref, () => ({ scrollToEnd }), [scrollToEnd]);
  return null;
}

/**
 * Opens the log at its start. When React shows a hidden page again it re-runs the scroller's layout effects before
 * the viewport is attached, and the scroller would then follow the end. Render it after the viewport.
 */
function OpenAtStart() {
  const { scrollToStart } = useMessageScroller();

  useLayoutEffect(() => {
    scrollToStart();
  }, [scrollToStart]);

  return null;
}

/** Up and Down move between focusable message rows. Escape hands focus back to the composer. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const row = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-slot="message"][tabindex]'
  );
  if (!row || event.target !== row) return;

  const rows = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>(
      '[data-slot="message"][tabindex]'
    )
  );
  const next = rows[rows.indexOf(row) + (event.key === 'ArrowUp' ? -1 : 1)];
  if (next) {
    event.preventDefault();
    next.focus();
  }
}

export function ConversationMessages({
  roomId,
  parentId,
  messages,
  authorOf,
  viewerId,
  canPost,
  canModerate,
  start,
  leading,
  cardHiddenFor,
  hasOlder,
  loadingOlder,
  olderFailed,
  onLoadOlder,
  editingId,
  onEdit,
  onStopEditing,
  onEscape,
  retry,
  discard,
  scrollTarget,
  focusedId,
  onScrollReached,
  newMarkerId,
  onRead,
  scrollerRef,
}: {
  roomId: string;
  /** Set when the list is a thread: `messages` then starts with its root. */
  parentId?: string;
  messages: readonly Message[];
  authorOf: (userId: string) => Author | null;
  viewerId: string | null;
  canPost: boolean;
  canModerate: boolean;
  /** The conversation's opening block, shown once nothing older remains. */
  start: ReactNode;
  /** Content above everything else in the scroll area, such as an issue's fields. The log then opens at its start. */
  leading?: ReactNode;
  /** An issue whose card the log hides, because `leading` already shows that issue. */
  cardHiddenFor?: string;
  hasOlder: boolean;
  loadingOlder: boolean;
  olderFailed: boolean;
  onLoadOlder: () => void;
  editingId: string | null;
  onEdit: (messageId: string) => void;
  onStopEditing: () => void;
  onEscape: () => void;
  retry: (clientId: string) => void;
  discard: (clientId: string) => void;
  /** A message to scroll to, such as a summary's source. Older pages load until it is found. */
  scrollTarget: string | null;
  /** The message to tint, for 1.5 s after the scroll. */
  focusedId: string | null;
  /** Called once the target is on screen, or null when it cannot be found. */
  onScrollReached: (messageId: string | null) => void;
  /** The message the New marker sits above. */
  newMarkerId: string | null;
  /** Called with the newest message once the viewer has read to the end. */
  onRead: ((messageId: string) => void) | undefined;
  scrollerRef: Ref<LogScroller>;
}) {
  const pending = usePendingMessages(roomId, parentId);
  const entries = buildLog(messages, pending, viewerId ?? '', newMarkerId).map(
    (entry, index) =>
      // The divider after a thread's root ends its group.
      parentId && index === 1 ? { ...entry, grouped: false } : entry
  );
  const [mountedAt] = useState(() => Date.now());
  const viewer = authorOf(viewerId ?? '');
  const scrollFrom = leading ? 'start' : 'end';

  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition={scrollFrom}>
      <MessageScroller className="min-h-0 flex-1 pb-1">
        <MessageScrollerViewport
          aria-label="Messages"
          onKeyDown={(event) => {
            // Issue fields and their nested pickers own Escape. Moving focus dismisses all open layers.
            if (event.key === 'Escape' && !leading) onEscape();
            else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              moveFocus(event);
            }
          }}
        >
          <MessageScrollerContent
            aria-live="polite"
            className="gap-0 pt-2 pb-[calc(var(--composer-height,8rem)+0.75rem)]"
          >
            {leading}
            {olderFailed && <OlderFailed onRetry={onLoadOlder} />}
            {!hasOlder && start}
            {entries.map((entry) => (
              <MessageScrollerItem
                key={entry.key}
                messageId={entry.key}
                className="[content-visibility:visible]"
              >
                {entry.startsNew && <NewMarker messageId={entry.key} />}
                {entry.startsDay && <DayDivider date={entry.createdAt} />}
                {entry.kind === 'message' ? (
                  <MessageRow
                    message={entry.message}
                    author={authorOf(entry.authorId)}
                    grouped={entry.grouped}
                    viewerId={viewerId}
                    canPost={canPost}
                    canModerate={canModerate}
                    fresh={entry.createdAt.getTime() > mountedAt}
                    focused={focusedId === entry.message.id}
                    editing={editingId === entry.message.id}
                    onEdit={onEdit}
                    onStopEditing={onStopEditing}
                    inThread={Boolean(parentId)}
                    cardHiddenFor={cardHiddenFor}
                  />
                ) : (
                  <MessagePending
                    pending={entry.pending}
                    author={viewer}
                    grouped={entry.grouped}
                    onRetry={() => retry(entry.pending.clientId)}
                    onDiscard={() => discard(entry.pending.clientId)}
                  />
                )}
                {entry.kind === 'message' && entry.message.id === parentId && (
                  <ReplyDivider count={entry.message.replyCount} />
                )}
              </MessageScrollerItem>
            ))}
            <ConversationTyping roomId={roomId} parentId={parentId} />
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton className="data-[direction=end]:bottom-[calc(var(--composer-height,8rem)+0.5rem)]" />
        {leading && <OpenAtStart />}
        <ScrollerHandle ref={scrollerRef} />
        <ScrollToTarget
          target={scrollTarget}
          loaded={messages.some((message) => message.id === scrollTarget)}
          canLoadOlder={hasOlder && !loadingOlder && !olderFailed}
          onLoadOlder={onLoadOlder}
          onReached={onScrollReached}
        />
        <ReadThrough newestId={messages.at(-1)?.id} onRead={onRead} />
        <OlderPages
          oldestId={messages[0]?.id}
          enabled={hasOlder && !loadingOlder && !olderFailed}
          onLoad={onLoadOlder}
        />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}
