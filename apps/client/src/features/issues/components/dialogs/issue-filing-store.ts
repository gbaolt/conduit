'use client';

import type { IssueFields } from '@conduit/contract';
import { useEffect, useSyncExternalStore } from 'react';

import type { IssuePreview } from './use-issue-composer';

export type IssueFilingDraft = {
  fields: IssueFields;
  chosenDestination: string | null;
  preview: IssuePreview | null;
  requestKey: string;
};

let openMessageId: string | null = null;
const drafts = new Map<string, IssueFilingDraft>();
const listeners = new Set<() => void>();
const mountCounts = new Map<string, number>();
const cleanupTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Grace window so a responsive layout swap (unmount + portal remount) keeps the dialog and draft intact. */
const REMOUNT_GRACE_MS = 300;

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function cancelCleanup(messageId: string) {
  const timer = cleanupTimers.get(messageId);
  if (timer !== undefined) {
    clearTimeout(timer);
    cleanupTimers.delete(messageId);
  }
}

export function clearIssueFiling(messageId?: string) {
  if (messageId) {
    cancelCleanup(messageId);
    drafts.delete(messageId);
    if (openMessageId === messageId) {
      openMessageId = null;
      emit();
    }
    return;
  }
  for (const timer of cleanupTimers.values()) clearTimeout(timer);
  cleanupTimers.clear();
  drafts.clear();
  if (openMessageId !== null) {
    openMessageId = null;
    emit();
  }
}

export function getIssueFilingDraft(messageId: string) {
  return drafts.get(messageId);
}

export function setIssueFilingDraft(
  messageId: string,
  draft: IssueFilingDraft
) {
  drafts.set(messageId, draft);
}

/**
 * Open state for filing an issue from `messageId`, stored outside the message row so responsive
 * layout remounts keep the dialog and its typed fields open.
 */
export function useIssueFiling(
  messageId: string
): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(
    subscribe,
    () => openMessageId === messageId,
    () => false
  );

  useEffect(() => {
    cancelCleanup(messageId);
    mountCounts.set(messageId, (mountCounts.get(messageId) ?? 0) + 1);
    return () => {
      const next = (mountCounts.get(messageId) ?? 1) - 1;
      if (next > 0) {
        mountCounts.set(messageId, next);
        return;
      }
      mountCounts.delete(messageId);
      if (openMessageId === messageId) {
        cleanupTimers.set(
          messageId,
          setTimeout(() => {
            cleanupTimers.delete(messageId);
            if (!mountCounts.has(messageId) && openMessageId === messageId) {
              clearIssueFiling(messageId);
            }
          }, REMOUNT_GRACE_MS)
        );
      }
    };
  }, [messageId]);

  const setOpen = (next: boolean) => {
    if (next) {
      cancelCleanup(messageId);
      if (openMessageId !== messageId) {
        openMessageId = messageId;
        emit();
      }
      return;
    }
    clearIssueFiling(messageId);
  };

  return [open, setOpen];
}
