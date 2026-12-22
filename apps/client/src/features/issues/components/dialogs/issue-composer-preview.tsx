'use client';

import { Button } from '@conduit/ui/components/button';
import { Card } from '@conduit/ui/components/card';
import { DialogFooter } from '@conduit/ui/components/dialog';
import { cn } from '@conduit/ui/lib/utils';
import {
  IconCalendar,
  IconHash,
  IconLock,
  IconUserCircle,
} from '@tabler/icons-react';
import { type RefObject, useEffect, useRef } from 'react';

import { StatusButton } from '@/components/async/status-button';
import { UserAvatar } from '@/components/user-avatar';

import { useIssueMember } from '../../hooks/use-issue-member';
import {
  formatDueDate,
  issuePriorityLabels,
  issueStatusLabels,
} from '../../lib/issue-fields';
import { IssueLabelDot } from '../issue-fields/issue-label-dot';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { IssueStatusIcon } from '../issue-status-icon';
import type { IssueComposerSource, IssuePreview } from './use-issue-composer';

const previewChip =
  'border-border inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-md border px-2 text-[0.8rem] wrap-anywhere';

const privacyNotice = (source: IssueComposerSource, channelName: string) =>
  source.roomKind === 'dm'
    ? `Everyone in #${channelName} can see this card. The original DM stays private.`
    : `Everyone in #${channelName} can see this card. Only people who can read #${source.roomName} can see the original message.`;

/** The card exactly as the server previewed it, before it posts in the channel. */
function IssueComposerPreviewCard({
  preview,
  cardRef,
}: {
  preview: IssuePreview;
  cardRef: RefObject<HTMLDivElement | null>;
}) {
  const { fields } = preview;
  const assignee = useIssueMember(preview.roomId, fields.assigneeId);

  return (
    <Card
      ref={cardRef}
      tabIndex={-1}
      size="sm"
      role="group"
      aria-label="Channel preview"
      className="focus-visible:ring-ring/50 min-w-0 gap-1 p-3 outline-none focus-visible:ring-2"
    >
      <span className="text-muted-foreground text-xs font-medium tabular-nums">
        {preview.issuePrefix}
      </span>
      <p className="text-base font-medium wrap-anywhere">{fields.title}</p>
      {fields.description.trim() && (
        <p className="text-muted-foreground text-sm wrap-anywhere whitespace-pre-wrap">
          {fields.description}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className={previewChip}>
          <IssueStatusIcon status={fields.status} />
          {issueStatusLabels[fields.status]}
        </span>
        {fields.priority !== 'NONE' && (
          <span className={previewChip}>
            <IssuePriorityIcon priority={fields.priority} />
            {issuePriorityLabels[fields.priority]}
          </span>
        )}
        <span
          className={cn(
            previewChip,
            !fields.assigneeId && 'text-muted-foreground'
          )}
        >
          {assignee ? (
            <UserAvatar
              name={assignee.name}
              image={assignee.image}
              className="size-4 text-[0.625rem]"
            />
          ) : (
            <IconUserCircle className="size-4 shrink-0" aria-hidden />
          )}
          {fields.assigneeId ? (assignee?.name ?? 'Assignee') : 'Unassigned'}
        </span>
        {fields.dueDate && (
          <span className={previewChip}>
            <IconCalendar
              className="text-muted-foreground size-4"
              aria-hidden
            />
            Due {formatDueDate(fields.dueDate)}
          </span>
        )}
        {fields.labels.length > 0 && (
          <ul aria-label="Labels" className="flex min-w-0 flex-wrap gap-1.5">
            {fields.labels.map((label) => (
              <li key={label.name} className={previewChip}>
                <IssueLabelDot color={label.color} />
                {label.name}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

/** Step two of filing a message into another room: where the card posts, who sees it, and the card itself. */
export function IssueComposerPreview({
  preview,
  source,
  pending,
  error,
  onBack,
  onConfirm,
}: {
  preview: IssuePreview;
  source: IssueComposerSource;
  pending: boolean;
  error: string | null;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    cardRef.current?.focus();
  }, []);

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onConfirm();
      }}
    >
      <p className="flex items-center gap-1.5 text-sm font-medium">
        <IconHash className="size-4" aria-hidden />
        {preview.channelName}
      </p>
      <p className="text-muted-foreground flex gap-1.5 text-sm">
        <IconLock className="mt-0.5 size-4 shrink-0" aria-hidden />
        {privacyNotice(source, preview.channelName)}
      </p>
      <IssueComposerPreviewCard preview={preview} cardRef={cardRef} />
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <StatusButton type="submit" status={pending ? 'loading' : 'idle'}>
          Create in #{preview.channelName}
        </StatusButton>
      </DialogFooter>
    </form>
  );
}
