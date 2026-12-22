'use client';

import {
  type Issue,
  IssueSchema,
  type RoomTabsState,
  type UpdateIssueInput,
} from '@conduit/contract';
import { toast } from '@conduit/ui/components/toast';
import { ORPCError } from '@orpc/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { client, orpc } from '@/lib/orpc';
import { channelsQuery } from '@/services/channels/queries';
import { invalidateProfiles } from '@/services/profiles/queries';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomQuery } from '@/services/rooms/queries';

import {
  applyIssuePatch,
  patchCachedIssue,
  positionCachedIssue,
  storeIssue,
} from './queries';
import { nextExpectedRevision, recordOwnRevision } from './revisions';

/** Turns on Issues for a channel. The prefix shows in its tabs at once, then the tabs refetch. */
export function useEnableIssues() {
  const queryClient = useQueryClient();

  return useMutation(
    orpc.issues.enable.mutationOptions({
      onSuccess: ({ roomId, prefix }) => {
        const { queryKey } = roomTabsQuery(roomId);
        queryClient.setQueryData<RoomTabsState>(
          queryKey,
          (current) => current && { ...current, issuePrefix: prefix }
        );
        return Promise.all([
          queryClient.invalidateQueries({ queryKey }),
          queryClient.invalidateQueries({ queryKey: channelsQuery.queryKey }),
          queryClient.invalidateQueries({
            queryKey: roomQuery(roomId).queryKey,
          }),
        ]);
      },
    })
  );
}

export function usePreviewIssue() {
  return useMutation(orpc.issues.preview.mutationOptions());
}

export function useCreateIssue() {
  const queryClient = useQueryClient();

  return useMutation(
    orpc.issues.create.mutationOptions({
      onSuccess: (issue) => {
        storeIssue(queryClient, issue);
        void invalidateProfiles(queryClient);
        return queryClient.invalidateQueries({
          queryKey: orpc.issues.list.key(),
        });
      },
    })
  );
}

/** The current issue a stale write was refused for, which the caller shows instead of retrying. */
export function conflictOf(error: unknown): Issue | null {
  if (!(error instanceof ORPCError) || error.code !== 'ISSUE_CONFLICT')
    return null;
  const current = IssueSchema.safeParse(error.data?.current);
  return current.success ? current.data : null;
}

/**
 * Saves a patch against the revision the person saw, shown at once and rolled back on failure. A change by
 * someone else is never retried over: the latest issue replaces the cached one and the person sees the conflict.
 */
export function useUpdateIssue() {
  const queryClient = useQueryClient();

  return useMutation<Issue, Error, UpdateIssueInput, { rollback: () => void }>({
    mutationKey: orpc.issues.update.mutationKey(),
    retry: false,
    // One save at a time, so a quick second edit does not race the first and conflict with it.
    scope: { id: 'issues.update' },
    mutationFn: async (input) => {
      const expectedRevision = nextExpectedRevision(
        input.id,
        input.expectedRevision
      );
      const issue = await client.issues.update({
        ...input,
        expectedRevision,
      });
      recordOwnRevision(input.id, expectedRevision, issue.revision);
      return issue;
    },
    // Runs at once, also for a save queued behind another, so every edit shows before the server answers.
    onMutate: ({ id, patch }) => ({
      rollback: patchCachedIssue(queryClient, id, patch),
    }),
    onSuccess: (issue, input) => {
      // Saves still waiting their turn keep showing on top of the server's copy.
      const pending = queryClient
        .getMutationCache()
        .findAll({
          mutationKey: orpc.issues.update.mutationKey(),
          status: 'pending',
        })
        .map((mutation) => mutation.state.variables as UpdateIssueInput)
        .filter((each) => each && each !== input && each.id === issue.id);
      const shown = pending.reduce(
        (current, each) => applyIssuePatch(current, each.patch),
        issue
      );
      storeIssue(queryClient, shown);
      for (const each of pending) {
        if (each.patch.position)
          positionCachedIssue(queryClient, shown, each.patch.position);
      }
      void queryClient.invalidateQueries({
        queryKey: orpc.issues.history.key({ input: { id: issue.id } }),
      });
      void invalidateProfiles(queryClient);
      return queryClient.invalidateQueries({
        queryKey: orpc.issues.list.key(),
      });
    },
    onError: (error, _input, context) => {
      context?.rollback();
      const current = conflictOf(error);
      if (current) {
        storeIssue(queryClient, current);
        void queryClient.invalidateQueries({
          queryKey: orpc.issues.list.key(),
        });
      }
      toast.error(error.message);
    },
  });
}

/** Deletes the issue with its card and thread. */
export function useDeleteIssue() {
  const queryClient = useQueryClient();

  return useMutation(
    orpc.issues.delete.mutationOptions({
      scope: { id: 'issues.update' },
      mutationFn: (input) =>
        client.issues.delete({
          ...input,
          expectedRevision: nextExpectedRevision(
            input.id,
            input.expectedRevision
          ),
        }),
      onError: (error) => {
        const current = conflictOf(error);
        if (current) storeIssue(queryClient, current);
      },
      onSuccess: () => {
        void invalidateProfiles(queryClient);
        return queryClient.invalidateQueries({
          queryKey: orpc.issues.list.key(),
        });
      },
    })
  );
}
