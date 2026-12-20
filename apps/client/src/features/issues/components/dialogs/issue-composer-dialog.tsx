'use client';

import type { Issue } from '@conduit/contract';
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

import { IssueComposerFields } from './issue-composer-fields';
import { IssueComposerPreview } from './issue-composer-preview';
import {
  IssueDestinationSelect,
  useIssueDestinations,
} from './issue-destination-select';
import { useIssueComposer } from './use-issue-composer';

/** The message an issue is filed from, with the text that prefills the draft. */
export type IssueComposerSource = {
  messageId: string;
  roomId: string;
  roomKind: 'channel' | 'dm';
  roomName: string;
  initialTitle?: string;
  initialDescription?: string;
};

/** Filing into another room previews first, so the button names the channel it previews in. */
function IssueComposerPreviewButton({
  destination,
  disabled,
}: {
  destination: string;
  disabled: boolean;
}) {
  const channel = useIssueDestinations().find(
    (each) => each.id === destination
  );

  return (
    <Button type="submit" disabled={disabled}>
      {channel ? `Preview in #${channel.name}` : 'Continue to preview'}
    </Button>
  );
}

/** Mounted only while the dialog is open, so each open starts from the source with a new request key. */
function IssueComposerForm({
  roomId,
  source,
  onClose,
  onCreated,
}: {
  roomId?: string;
  source?: IssueComposerSource;
  onClose: () => void;
  onCreated?: (issue: Issue) => void;
}) {
  const composer = useIssueComposer({
    roomId,
    source,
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
        onEdit={composer.back}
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
            value={fields.title}
            onValueChange={(title) => change({ title })}
          />
          {composer.titleMissing && <FieldError match>Add a title.</FieldError>}
        </Field>
        <Field>
          <FieldLabel>Description</FieldLabel>
          <Textarea
            placeholder="Add a description"
            value={fields.description}
            onValueChange={(description) => change({ description })}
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
          <IssueComposerPreviewButton
            destination={composer.destination}
            disabled={composer.pending}
          />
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
  open,
  onOpenChange,
  onCreated,
}: {
  roomId?: string;
  source?: IssueComposerSource;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (issue: Issue) => void;
}) {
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
            onClose={() => onOpenChange(false)}
            onCreated={onCreated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
