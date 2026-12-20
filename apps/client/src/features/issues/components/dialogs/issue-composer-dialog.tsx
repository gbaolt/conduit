'use client';

import type { Issue, IssueFields } from '@conduit/contract';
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
import { toast } from '@conduit/ui/components/toast';
import { useState } from 'react';

import { useCreateIssue } from '@/services/issues/hooks';

import { IssueComposerFields } from './issue-composer-fields';

const emptyFields: IssueFields = {
  title: '',
  description: '',
  status: 'TODO',
  priority: 'NONE',
  assigneeId: null,
  dueDate: null,
  labels: [],
};

/** Mounted only while the dialog is open, so each open starts blank with a new request key. */
function IssueComposerForm({
  roomId,
  onClose,
  onCreated,
}: {
  roomId: string;
  onClose: () => void;
  onCreated?: (issue: Issue) => void;
}) {
  const create = useCreateIssue();
  const [requestKey] = useState(() => crypto.randomUUID());
  const [fields, setFields] = useState(emptyFields);
  const [titleMissing, setTitleMissing] = useState(false);
  const change = (patch: Partial<IssueFields>) =>
    setFields((current) => ({ ...current, ...patch }));

  const submit = () => {
    const title = fields.title.trim();
    if (!title) {
      setTitleMissing(true);
      return;
    }
    create.mutate(
      { roomId, requestKey, fields: { ...fields, title } },
      {
        onSuccess: (issue) => {
          onClose();
          onCreated?.(issue);
        },
        onError: (error) => toast.error(error.message),
      }
    );
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <FieldGroup>
        <Field invalid={titleMissing || undefined}>
          <FieldLabel>Title</FieldLabel>
          <Input
            autoFocus
            autoComplete="off"
            placeholder="Issue title"
            value={fields.title}
            onValueChange={(title) => {
              setTitleMissing(false);
              change({ title });
            }}
          />
          {titleMissing && <FieldError match>Add a title.</FieldError>}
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
      <IssueComposerFields
        roomId={roomId}
        fields={fields}
        onChange={change}
        disabled={create.isPending}
      />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={create.isPending}>
          Create issue
        </Button>
      </DialogFooter>
    </form>
  );
}

export function IssueComposerDialog({
  roomId,
  open,
  onOpenChange,
  onCreated,
}: {
  roomId: string;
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
            onClose={() => onOpenChange(false)}
            onCreated={onCreated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
