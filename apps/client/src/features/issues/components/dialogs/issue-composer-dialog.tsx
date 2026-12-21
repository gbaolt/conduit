'use client';

import type { Issue, IssueStatus } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@conduit/ui/components/dialog';
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@conduit/ui/components/field';
import { Input } from '@conduit/ui/components/input';
import { Textarea } from '@conduit/ui/components/textarea';
import { useEffect } from 'react';

import { IssueComposerFields } from './issue-composer-fields';
import { IssueComposerPreview } from './issue-composer-preview';
import { IssueDestinationSelect } from './issue-destination-select';
import { clearIssueFiling } from './issue-filing-store';
import {
  type IssueComposerSource,
  useIssueComposer,
} from './use-issue-composer';

/** Mounted only while the dialog is open, so each open starts from the source with a new request key. */
function IssueComposerForm({
  roomId,
  source,
  status,
  onClose,
  onCreated,
}: {
  roomId?: string;
  source?: IssueComposerSource;
  status?: IssueStatus;
  onClose: () => void;
  onCreated?: (issue: Issue) => void;
}) {
  const composer = useIssueComposer({
    roomId,
    source,
    status,
    onCreated: (issue) => {
      onClose();
      onCreated?.(issue);
    },
  });
  const { fields, change } = composer;

  if (composer.preview && source) {
    return (
      <IssueComposerPreview
        preview={composer.preview}
        source={source}
        pending={composer.pending}
        error={composer.error}
        onBack={composer.back}
        onConfirm={composer.confirm}
      />
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        composer.submit();
      }}
    >
      <FieldGroup>
        {!roomId && (
          <Field invalid={composer.channelMissing || undefined}>
            <FieldLabel>Channel</FieldLabel>
            <IssueDestinationSelect
              value={composer.destination}
              invalid={composer.channelMissing}
              disabled={composer.pending}
              onValueChange={composer.changeDestination}
            />
            {composer.channelMissing && (
              <FieldError match>Choose a channel.</FieldError>
            )}
          </Field>
        )}
        <Field invalid={composer.titleMissing || undefined}>
          <FieldLabel>Title</FieldLabel>
          <Input
            autoFocus
            autoComplete="off"
            placeholder="Issue title"
            readOnly={composer.pending}
            value={fields.title}
            onValueChange={(title, details) => {
              if (composer.pending) {
                details.cancel();
                return;
              }
              change({ title });
            }}
          />
          {composer.titleMissing && <FieldError match>Add a title.</FieldError>}
        </Field>
        <Field>
          <FieldLabel>Description</FieldLabel>
          <Textarea
            placeholder="Add a description"
            readOnly={composer.pending}
            value={fields.description}
            onValueChange={(description, details) => {
              if (composer.pending) {
                details.cancel();
                return;
              }
              change({ description });
            }}
          />
        </Field>
      </FieldGroup>
      {composer.destination && (
        <IssueComposerFields
          roomId={composer.destination}
          fields={fields}
          onChange={change}
          disabled={composer.pending}
        />
      )}
      {composer.error && (
        <p role="alert" className="text-destructive text-sm">
          {composer.error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {composer.crossRoom ? (
          <Button type="submit" disabled={composer.pending}>
            {composer.destinationChannel
              ? `Preview in #${composer.destinationChannel.name}`
              : 'Continue to preview'}
          </Button>
        ) : (
          <Button type="submit" disabled={composer.pending}>
            Create issue
          </Button>
        )}
      </DialogFooter>
    </form>
  );
}

export function IssueComposerDialog({
  roomId,
  source,
  status,
  open,
  onOpenChange,
  onCreated,
}: {
  roomId?: string;
  source?: IssueComposerSource;
  /** The status a new issue starts in, such as the board column it was started from. */
  status?: IssueStatus;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (issue: Issue) => void;
}) {
  // A closed dialog discards the message's saved draft, so the next open starts from the message again.
  const messageId = source?.messageId;
  useEffect(() => {
    if (!open && messageId) clearIssueFiling(messageId);
  }, [open, messageId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New issue</DialogTitle>
        </DialogHeader>
        {open && (
          <IssueComposerForm
            roomId={roomId}
            source={source}
            status={status}
            onClose={() => onOpenChange(false)}
            onCreated={onCreated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
