'use client';

import { Button } from '@conduit/ui/components/button';
import { Card } from '@conduit/ui/components/card';
import { DialogFooter } from '@conduit/ui/components/dialog';
import { IconHash, IconLock } from '@tabler/icons-react';

import {
  formatDueDate,
  issuePriorityLabels,
  issueStatusLabels,
} from '../../lib/issue-fields';
import { IssueLabelDot } from '../issue-fields/issue-label-dot';
import { IssuePriorityIcon } from '../issue-priority-icon';
import { IssueStatusIcon } from '../issue-status-icon';
import { useIssueMember } from '../issues-tab/use-issue-member';
import type { IssueComposerSource } from './issue-composer-dialog';
import { useIssueDestinations } from './issue-destination-select';
import type { IssuePreview } from './use-issue-composer';

const privacyNotice = (source: IssueComposerSource, channelName: string) =>
  source.roomKind === 'dm'
    ? `Everyone in #${channelName} can see this card. The original DM stays private.`
    : `Everyone in #${channelName} can see this card. Only people who can read #${source.roomName} can see the original message.`;

/** The card exactly as the server previewed it, before it posts in the channel. */
function IssueComposerPreviewCard({
  preview,
  prefix,
}: {
  preview: IssuePreview;
  prefix: string;
}) {
  const { fields } = preview;
  const assignee = useIssueMember(preview.roomId, fields.assigneeId);

  return (
    <Card
      size="sm"
      role="group"
      aria-label="Channel preview"
      className="gap-2 py-3"
    >
      <span className="text-muted-foreground px-3 text-xs font-medium tabular-nums">
        {prefix}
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
  onEdit,
  onBack,
  onConfirm,
}: {
  preview: IssuePreview;
  source: IssueComposerSource;
  pending: boolean;
  error: string | null;
  onEdit: () => void;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const channel = useIssueDestinations().find(
    (each) => each.id === preview.roomId
  );
  const channelName = channel?.name ?? '';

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
        {channelName}
      </p>
      <p className="text-muted-foreground flex gap-1.5 text-sm">
        <IconLock className="mt-0.5 size-4 shrink-0" aria-hidden />
        {privacyNotice(source, channelName)}
      </p>
      <IssueComposerPreviewCard
        preview={preview}
        prefix={channel?.issuePrefix ?? ''}
      />
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="link" onClick={onEdit}>
          Edit issue
        </Button>
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" disabled={pending}>
          Create in #{channelName}
        </Button>
      </DialogFooter>
    </form>
  );
}
