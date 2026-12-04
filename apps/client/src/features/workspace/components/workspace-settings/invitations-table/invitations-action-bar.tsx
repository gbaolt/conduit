'use client';

import type { WorkspaceInvitation } from '@conduit/contract';
import {
  ActionBar,
  ActionBarClose,
  ActionBarGroup,
  ActionBarItem,
  ActionBarSelection,
  ActionBarSeparator,
} from '@conduit/ui/components/action-bar';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@conduit/ui/components/alert-dialog';
import { IconX } from '@tabler/icons-react';
import { type ReactTable, Subscribe } from '@tanstack/react-table';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import type { DataTableFeatures } from '@/lib/data-table-features';
import { useRevokeInvitations } from '@/services/workspaces/hooks';

import { bulkResultMessage } from '../../../lib/bulk-result';

function InvitationsActionBarContent({
  ids,
  onClear,
}: {
  ids: string[];
  onClear: () => void;
}) {
  const revoke = useRevokeInvitations();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const overLimit = ids.length > 100;
  if (confirmOpen && ids.length === 0) setConfirmOpen(false);
  async function confirm() {
    if (revoke.isPending || overLimit || ids.length === 0) return;
    try {
      const result = await revoke.mutateAsync({ ids });
      const message = bulkResultMessage(result, 'Revoked');
      const notify =
        result.skipped.length === 0 ? toast.success : toast.warning;
      notify(message, { position: 'top-center' });
      setConfirmOpen(false);
      onClear();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not revoke invitations.',
        { position: 'top-center' }
      );
    }
  }
  return (
    <>
      <ActionBar
        open={ids.length > 0}
        onOpenChange={(open) => !open && !confirmOpen && onClear()}
        aria-label="Invitation actions"
        className="max-w-[calc(100vw-2rem)]"
      >
        <ActionBarSelection className="shrink-0 whitespace-nowrap">
          {ids.length} selected
          <ActionBarSeparator />
          <ActionBarClose aria-label="Clear selection" className="shrink-0">
            <IconX />
          </ActionBarClose>
        </ActionBarSelection>
        <ActionBarSeparator />
        <ActionBarGroup>
          <ActionBarItem
            disabled={revoke.isPending || overLimit}
            title={
              overLimit
                ? 'Select up to 100 invitations to revoke at once.'
                : undefined
            }
            onSelect={(event) => {
              event.preventDefault();
              setConfirmOpen(true);
            }}
          >
            Revoke selected
          </ActionBarItem>
        </ActionBarGroup>
      </ActionBar>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {`Revoke ${ids.length} invitation${ids.length === 1 ? '' : 's'}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              These invitations will no longer let people join this workspace.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="rounded-b-lg">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={revoke.isPending}
              onClick={() => void confirm()}
            >
              {revoke.isPending ? 'Revoking...' : 'Revoke invitations'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
export function InvitationsActionBar({
  table,
}: {
  table: ReactTable<DataTableFeatures, WorkspaceInvitation, unknown>;
}) {
  const data = table.options.data;
  const rowIds = useMemo(() => new Set(data.map(({ id }) => id)), [data]);
  useEffect(() => {
    table.setRowSelection((prev) => {
      const entries = Object.entries(prev).filter(([id]) => rowIds.has(id));
      return entries.length === Object.keys(prev).length
        ? prev
        : Object.fromEntries(entries);
    });
  }, [table, rowIds]);
  return (
    <Subscribe
      source={table.atoms.rowSelection}
      selector={(selection) =>
        Object.keys(selection).filter((id) => selection[id] && rowIds.has(id))
      }
    >
      {(ids) => (
        <InvitationsActionBarContent
          ids={ids}
          onClear={() => table.setRowSelection({})}
        />
      )}
    </Subscribe>
  );
}
