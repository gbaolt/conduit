'use client';

import {
  type CanvasComment,
  type CanvasCommentThread,
  MESSAGE_BODY_MAX,
} from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { Sheet, SheetContent } from '@conduit/ui/components/sheet';
import { Skeleton } from '@conduit/ui/components/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@conduit/ui/components/tabs';
import { Textarea } from '@conduit/ui/components/textarea';
import { toast } from '@conduit/ui/components/toast';
import {
  IconArrowBackUp,
  IconCheck,
  IconDots,
  IconMessage2,
  IconPencil,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { StatusButton } from '@/components/async/status-button';
import { SidePanel } from '@/components/side-panel';
import { UserAvatar } from '@/components/user-avatar';
import { useMediaQuery } from '@/hooks/use-media-query';
import { sessionQuery } from '@/services/auth/queries';
import {
  useDeleteCanvasComment,
  useEditCanvasComment,
  useReplyCanvasComment,
  useResolveCanvasCommentThread,
} from '@/services/canvases/hooks';
import { canvasCommentsQuery } from '@/services/canvases/queries';

import { useCanvasComments } from './canvas-comments-plugin';

type Filter = 'open' | 'resolved';

const sentFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const dayFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function shortSent(date: Date) {
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return timeFormat.format(date);
  }
  if (date.getFullYear() === now.getFullYear()) return dayFormat.format(date);
  return dateFormat.format(date);
}

/** A comment box with a submit button, for a reply or an edit. */
function CanvasCommentsPanelForm({
  value,
  onChange,
  label,
  placeholder = label,
  submitLabel,
  pending,
  autoFocus,
  onFocus,
  onSubmit,
  onCancel,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  submitLabel: string;
  pending: boolean;
  autoFocus?: boolean;
  onFocus?: () => void;
  onSubmit: (body: string) => void;
  onCancel?: () => void;
}) {
  const submit = () => {
    if (value.trim() && !pending) onSubmit(value);
  };

  return (
    <div className="flex flex-col gap-2">
      <Textarea
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={MESSAGE_BODY_MAX}
        autoFocus={autoFocus}
        onFocus={onFocus}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit();
          }
          if (event.key === 'Escape' && onCancel) {
            event.stopPropagation();
            onCancel();
          }
        }}
        className="min-h-9 resize-none text-sm"
      />
      {(value.trim() || onCancel) && (
        <div className="flex justify-end gap-2">
          {onCancel && (
            <Button variant="ghost" size="xs" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <StatusButton
            size="xs"
            disabled={!value.trim()}
            status={pending ? 'loading' : 'idle'}
            onClick={submit}
          >
            {submitLabel}
          </StatusButton>
        </div>
      )}
    </div>
  );
}

function CanvasCommentsPanelComment({
  thread,
  comment,
}: {
  thread: CanvasCommentThread;
  comment: CanvasComment;
}) {
  const { canvasId, canComment, unmarkThread } = useCanvasComments();
  const { data: session } = useQuery(sessionQuery);
  const edit = useEditCanvasComment();
  const remove = useDeleteCanvasComment();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const own = canComment && comment.author.id === session?.user.id;

  const deleteComment = () =>
    remove.mutate(
      { canvasId, commentId: comment.id },
      {
        onSuccess: () => {
          // The thread leaves the list with its last comment, so its passage stops being highlighted.
          if (thread.comments.length === 1) unmarkThread(thread.id);
        },
        onError: (error) => toast.error(error.message),
      }
    );

  return (
    <li className="flex gap-2">
      <UserAvatar
        name={comment.author.name}
        image={comment.author.image}
        className="size-6 shrink-0"
      />
      <div className="min-w-0 flex-1">
        <div className="flex min-h-6 items-center gap-1.5">
          <span className="truncate text-sm font-medium">
            {comment.author.name}
          </span>
          <time
            dateTime={comment.createdAt.toISOString()}
            title={sentFormat.format(comment.createdAt)}
            className="text-muted-foreground shrink-0 text-xs tabular-nums"
          >
            {shortSent(comment.createdAt)}
            {comment.editedAt && ' (edited)'}
          </time>
          {own && !editing && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Comment actions"
                    className="text-muted-foreground ml-auto"
                  />
                }
              >
                <IconDots />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-36">
                <DropdownMenuItem
                  onClick={() => {
                    setDraft(comment.body);
                    setEditing(true);
                  }}
                >
                  <IconPencil data-slot="icon" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  disabled={remove.isPending}
                  onClick={deleteComment}
                >
                  <IconTrash data-slot="icon" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        {editing ? (
          <div className="mt-1">
            <CanvasCommentsPanelForm
              value={draft}
              onChange={setDraft}
              autoFocus
              label="Edit comment"
              submitLabel="Save"
              pending={edit.isPending}
              onCancel={() => setEditing(false)}
              onSubmit={(body) =>
                edit.mutate(
                  { canvasId, commentId: comment.id, body },
                  {
                    onSuccess: () => setEditing(false),
                    onError: (error) => toast.error(error.message),
                  }
                )
              }
            />
          </div>
        ) : (
          <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
            {comment.body}
          </p>
        )}
      </div>
    </li>
  );
}

function CanvasCommentsPanelThread({
  thread,
}: {
  thread: CanvasCommentThread;
}) {
  const {
    canvasId,
    canComment,
    activeThreadId,
    openThread,
    markedThreadIds,
    unmarkThread,
  } = useCanvasComments();
  const reply = useReplyCanvasComment();
  const resolve = useResolveCanvasCommentThread();
  const [draft, setDraft] = useState('');
  const [focusReply, setFocusReply] = useState(false);
  const active = thread.id === activeThreadId;
  const resolved = thread.resolvedAt !== null;
  const orphaned = !resolved && !markedThreadIds.has(thread.id);
  const canReply = canComment && !resolved;
  // Only the open thread shows its reply box, unless another one holds an unsent reply.
  const composing = canReply && (active || draft.trim() !== '');

  const setResolved = (next: boolean) =>
    resolve.mutate(
      { canvasId, threadId: thread.id, resolved: next },
      {
        onSuccess: () => {
          if (next) unmarkThread(thread.id);
        },
        onError: (error) => toast.error(error.message),
      }
    );

  return (
    <article
      aria-label={`Comments on “${thread.quote}”`}
      data-active={active || undefined}
      className="group/thread data-active:bg-muted/50 border-b px-4 py-3"
    >
      <div className="flex items-start gap-2">
        <Button
          variant="ghost"
          onClick={() => openThread(thread.id)}
          className="text-muted-foreground hover:text-foreground group-data-active/thread:text-foreground h-auto min-w-0 flex-1 justify-start rounded-none border-0 border-l-2 border-amber-500/40 py-0.5 pr-1 pl-2.5 text-left font-normal whitespace-normal group-data-active/thread:border-amber-500 hover:bg-transparent dark:border-amber-400/40 dark:group-data-active/thread:border-amber-400 dark:hover:bg-transparent"
        >
          <span className="line-clamp-2">{thread.quote}</span>
        </Button>
        {canComment && (
          <Button
            variant="ghost"
            size="xs"
            className="text-muted-foreground hover:text-foreground"
            disabled={resolve.isPending}
            onClick={() => setResolved(!resolved)}
          >
            {resolved ? (
              <IconArrowBackUp data-icon="inline-start" />
            ) : (
              <IconCheck data-icon="inline-start" />
            )}
            {resolved ? 'Reopen' : 'Resolve'}
          </Button>
        )}
      </div>
      {orphaned && (
        <p className="text-muted-foreground mt-1 pl-3 text-xs">
          The commented text was removed from the canvas.
        </p>
      )}
      <ul className="mt-3 flex flex-col gap-3">
        {thread.comments.map((comment) => (
          <CanvasCommentsPanelComment
            key={comment.id}
            thread={thread}
            comment={comment}
          />
        ))}
      </ul>
      {composing && (
        <div className="mt-3 pl-8">
          <CanvasCommentsPanelForm
            value={draft}
            onChange={setDraft}
            label="Reply"
            placeholder="Reply…"
            submitLabel="Reply"
            pending={reply.isPending}
            autoFocus={focusReply}
            onFocus={() => setFocusReply(false)}
            onSubmit={(body) =>
              reply.mutate(
                { canvasId, threadId: thread.id, body },
                {
                  onSuccess: () => setDraft(''),
                  onError: (error) => toast.error(error.message),
                }
              )
            }
          />
        </div>
      )}
      {canReply && !composing && (
        <div className="mt-1.5 pl-6">
          <Button
            variant="ghost"
            size="xs"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => {
              setFocusReply(true);
              openThread(thread.id);
            }}
          >
            Reply
          </Button>
        </div>
      )}
    </article>
  );
}

function CanvasCommentsPanelSkeleton() {
  return (
    <div role="status" aria-label="Loading comments" className="space-y-5 p-4">
      {['w-3/5', 'w-4/5'].map((width) => (
        <div key={width} className="space-y-2">
          <Skeleton className={`h-4 ${width}`} />
          <div className="flex gap-2">
            <Skeleton className="size-6 shrink-0 rounded-full" />
            <Skeleton className="h-4 flex-1" />
          </div>
        </div>
      ))}
    </div>
  );
}

function CanvasCommentsPanelList({ filter }: { filter: Filter }) {
  const { canvasId, canComment } = useCanvasComments();
  const comments = useQuery(canvasCommentsQuery(canvasId));

  if (comments.isPending) return <CanvasCommentsPanelSkeleton />;
  if (comments.isError) {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconMessage2 />
          </EmptyMedia>
          <EmptyTitle>Couldn&apos;t load comments</EmptyTitle>
          <EmptyDescription>
            Check your connection and try again.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void comments.refetch()}
          >
            Retry
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  const threads = comments.data.filter(
    (thread) => (thread.resolvedAt !== null) === (filter === 'resolved')
  );
  if (threads.length === 0) {
    let hint = 'Comments people add to this canvas show up here.';
    if (canComment)
      hint = 'Select text and choose Comment, or press Ctrl+Alt+M.';
    if (filter === 'resolved') {
      hint = 'Threads you resolve move here, with the text they were about.';
    }
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconMessage2 />
          </EmptyMedia>
          <EmptyTitle>
            {filter === 'open' ? 'No open comments' : 'No resolved comments'}
          </EmptyTitle>
          <EmptyDescription>{hint}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return threads.map((thread) => (
    <CanvasCommentsPanelThread key={thread.id} thread={thread} />
  ));
}

function CanvasCommentsPanelContent() {
  const { canvasId, setPanelOpen } = useCanvasComments();
  const { data: threads } = useQuery(canvasCommentsQuery(canvasId));
  const [filter, setFilter] = useState<Filter>('open');
  const count = (resolved: boolean) =>
    threads?.filter((thread) => (thread.resolvedAt !== null) === resolved)
      .length ?? 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b">
        <div className="flex h-12 items-center justify-between gap-2 pr-2 pl-4">
          <h2 className="text-base font-semibold">Comments</h2>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close comments"
            onClick={() => setPanelOpen(false)}
          >
            <IconX />
          </Button>
        </div>
        <Tabs
          value={filter}
          onValueChange={(next) => setFilter(next as Filter)}
          className="px-4"
        >
          <TabsList
            variant="line"
            aria-label="Filter comments"
            className="gap-4 p-0 group-data-horizontal/tabs:h-9"
          >
            <TabsTrigger
              value="open"
              className="h-full flex-none px-0 after:bottom-0!"
            >
              Open
              <span className="text-muted-foreground font-normal tabular-nums">
                {count(false)}
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="resolved"
              className="h-full flex-none px-0 after:bottom-0!"
            >
              Resolved
              <span className="text-muted-foreground font-normal tabular-nums">
                {count(true)}
              </span>
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <CanvasCommentsPanelList filter={filter} />
      </div>
    </div>
  );
}

/**
 * The canvas's comment threads, in the side card from xl up and in a right sheet below it. The side card opens
 * in the same paint as the click; the sheet keeps its slide, since it covers the canvas.
 */
export function CanvasCommentsPanel() {
  const { panelOpen, setPanelOpen } = useCanvasComments();
  const docked = useMediaQuery('(min-width: 80rem)');

  if (docked) {
    return (
      panelOpen && (
        <SidePanel>
          <CanvasCommentsPanelContent />
        </SidePanel>
      )
    );
  }
  return (
    <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
      <SheetContent
        side="right"
        showCloseButton={false}
        aria-label="Comments"
        className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        <CanvasCommentsPanelContent />
      </SheetContent>
    </Sheet>
  );
}
