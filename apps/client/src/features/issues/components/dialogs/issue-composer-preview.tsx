'use client';

import { Button } from '@conduit/ui/components/button';
import { Card } from '@conduit/ui/components/card';
import { DialogFooter } from '@conduit/ui/components/dialog';
import { IconHash, IconLock } from '@tabler/icons-react';
import { type RefObject, useEffect, useRef } from 'react';

import {
  formatDueDate,
  issuePriorityLabels,
  issueStatusLabels,
} from '../../lib/issue-fields';
import { IssueLabelDot } from '../issue-fields/issue-label-dot';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { IssueStatusIcon } from '../issue-status-icon';
import { useIssueMember } from '../issues-tab/use-issue-member';
import type { IssueComposerSource, IssuePreview } from './use-issue-composer';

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
      className="focus-visible:ring-ring/50 gap-2 py-3 outline-none focus-visible:ring-2"
    >
      <span className="text-muted-foreground px-3 text-xs font-medium tabular-nums">
        {preview.issuePrefix}
      </span>
      <p className="px-3 text-base font-medium wrap-break-word">
        {fields.title}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 text-sm">
        <span className="flex items-center gap-1.5">
          <IssueStatusIcon status={fields.status} />
          {issueStatusLabels[fields.status]}
        </span>
        {fields.priority !== 'NONE' && (
          <span className="flex items-center gap-1.5">
            <IssuePriorityIcon priority={fields.priority} />
            {issuePriorityLabels[fields.priority]}
          </span>
        )}
        <span className={fields.assigneeId ? '' : 'text-muted-foreground'}>
          {fields.assigneeId ? (assignee?.name ?? 'Assignee') : 'Unassigned'}
        </span>
        {fields.dueDate && <span>Due {formatDueDate(fields.dueDate)}</span>}
      </div>
      {fields.labels.length > 0 && (
        <ul aria-label="Labels" className="flex flex-wrap gap-2 px-3 text-xs">
          {fields.labels.map((label) => (
            <li key={label.name} className="flex items-center gap-1">
              <IssueLabelDot color={label.color} />
              {label.name}
            </li>
          ))}
        </ul>
      )}
      {fields.description.trim() && (
        <p className="text-muted-foreground px-3 text-sm whitespace-pre-wrap">
          {fields.description}
        </p>
      )}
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
        <Button type="button" variant="link" onClick={onBack}>
          Edit issue
        </Button>
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" disabled={pending}>
          Create in #{preview.channelName}
        </Button>
      </DialogFooter>
    </form>
  );
}
