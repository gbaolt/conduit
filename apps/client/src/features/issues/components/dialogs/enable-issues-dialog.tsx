'use client';

import { EnableIssuesInputSchema, type Room } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@conduit/ui/components/dialog';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@conduit/ui/components/field';
import { Input } from '@conduit/ui/components/input';
import { toast } from '@conduit/ui/components/toast';
import { isDefinedError } from '@orpc/client';
import { IconCheck } from '@tabler/icons-react';
import { useState } from 'react';

import { useEnableIssues } from '@/services/issues/hooks';

import { IssueStatusIcon } from '../issue-status-icon';

const prefixRule = EnableIssuesInputSchema.shape.prefix;

/** The channel name's letters, uppercased, first three. */
const suggestPrefix = (name: string) =>
  name
    .replace(/[^a-z]/gi, '')
    .toUpperCase()
    .slice(0, 3) || 'ISS';

function EnableIssuesForm({
  room,
  onClose,
  onEnabled,
}: {
  room: Room;
  onClose: () => void;
  onEnabled: () => void;
}) {
  const enable = useEnableIssues();
  const [input, setInput] = useState(() => suggestPrefix(room.name));
  const [taken, setTaken] = useState(false);
  const parsed = prefixRule.safeParse(input);
  const prefix = parsed.success ? parsed.data : null;
  const formatError =
    input !== '' ? parsed.error?.issues[0]?.message : undefined;
  const error = taken ? 'That prefix is taken in this workspace.' : formatError;

  const submit = () => {
    if (!prefix) return;
    enable.mutate(
      { roomId: room.id, prefix },
      {
        onSuccess: () => {
          onClose();
          onEnabled();
        },
        onError: (failure) => {
          if (isDefinedError(failure) && failure.code === 'ISSUE_PREFIX_TAKEN')
            setTaken(true);
          else toast.error(failure.message);
        },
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
      <Field invalid={error ? true : undefined}>
        <FieldLabel>Issue prefix</FieldLabel>
        <div className="relative">
          <Input
            autoFocus
            autoComplete="off"
            className="pr-8 uppercase"
            value={input}
            onValueChange={(next) => {
              setTaken(false);
              setInput(next);
            }}
          />
          {prefix && !taken && (
            <IconCheck
              aria-hidden
              className="text-muted-foreground absolute top-1/2 right-2.5 size-4 -translate-y-1/2"
            />
          )}
        </div>
        {error ? (
          <FieldError match>{error}</FieldError>
        ) : (
          prefix && (
            <FieldDescription>
              {prefix} is available. You can&apos;t change it later.
            </FieldDescription>
          )
        )}
      </Field>
      <div className="bg-muted/50 flex items-center gap-2 rounded-md border px-2.5 py-2 text-sm">
        <IssueStatusIcon status="TODO" />
        <span className="text-muted-foreground">{prefix ?? '...'}-1</span>
        <span>First issue</span>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!prefix || enable.isPending}>
          Turn on Issues
        </Button>
      </DialogFooter>
    </form>
  );
}

export function EnableIssuesDialog({
  room,
  open,
  onOpenChange,
  onEnabled,
}: {
  room: Room;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEnabled: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Turn on Issues in #{room.name}</DialogTitle>
          <DialogDescription>
            Add an Issues tab to this channel. Members who can post here can
            create and edit issues.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <EnableIssuesForm
            room={room}
            onClose={() => onOpenChange(false)}
            onEnabled={onEnabled}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
