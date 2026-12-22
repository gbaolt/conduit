'use client';

import type { IssueStatus } from '@conduit/contract';
import { holdToDrag } from '@conduit/ui/lib/hold-drag';
import type {
  transferLists,
  TransferListsState,
} from '@conduit/ui/lib/transfer';
import type { PrimitiveHandle } from '@ui-sdk/react/primitive';
import {
  createContext,
  type KeyboardEvent,
  type PointerEvent,
  use,
  useCallback,
  useSyncExternalStore,
} from 'react';

import type { IssueLayout } from '../lib/issue-commands';

export type IssueTransferHandle = PrimitiveHandle<typeof transferLists>;

/** The shared drag and keyboard reorder behavior for room Board and List. Null when read-only. */
export const IssueTransferContext = createContext<IssueTransferHandle | null>(
  null
);

const subscribeNoop = () => () => {};

export function useIssueTransfer() {
  return use(IssueTransferContext);
}

/** Reads the move in progress, re-rendering only when what `read` returns changes. */
export function useIssueTransferState<T>(
  read: (transfer: IssueTransferHandle, state: TransferListsState) => T
) {
  const transfer = use(IssueTransferContext);
  return useSyncExternalStore(
    transfer ? transfer.instance.subscribe : subscribeNoop,
    () =>
      transfer
        ? read(transfer, transfer.instance.get() as TransferListsState)
        : undefined,
    () => undefined
  );
}

function stepAdjacentStatus(
  transfer: IssueTransferHandle,
  issueKey: string,
  statuses: readonly IssueStatus[],
  key: 'ArrowUp' | 'ArrowDown'
): boolean {
  const state = transfer.instance.get() as TransferListsState;
  const lists = transfer.api.transfer.lists(state);
  const currentStatus = statuses.find((status) =>
    lists[status]?.includes(issueKey)
  );
  if (!currentStatus) return false;
  const items = lists[currentStatus] ?? [];
  const index = items.indexOf(issueKey);
  const statusIndex = statuses.indexOf(currentStatus);
  if (key === 'ArrowUp' && index === 0 && statusIndex > 0) {
    const prevStatus = statuses[statusIndex - 1]!;
    return transfer.api.transfer.moveTo(
      prevStatus,
      lists[prevStatus]?.length ?? 0
    );
  }
  if (
    key === 'ArrowDown' &&
    index === items.length - 1 &&
    statusIndex < statuses.length - 1
  ) {
    return transfer.api.transfer.moveTo(statuses[statusIndex + 1]!, 0);
  }
  return false;
}

/** Shared item binding and pointer/keyboard handlers for draggable issue cards and list rows. */
export function useIssueTransferItem(
  issueKey: string,
  {
    layout,
    statuses,
  }: {
    layout: IssueLayout;
    statuses: readonly IssueStatus[];
  }
) {
  const transfer = useIssueTransfer();
  const moving = useIssueTransferState((each, state) =>
    each.api.transfer.moving(state, issueKey)
  );
  const dragging = useIssueTransferState((each, state) =>
    each.api.transfer.dragging(state, issueKey)
  );
  const bind = useCallback(
    (el: HTMLElement | null) =>
      (el && transfer?.api.transfer.bindItem(el, issueKey)) || undefined,
    [transfer, issueKey]
  );

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!transfer || event.target !== event.currentTarget) return;
    // Enter opens an issue that is not picked up. Space picks it up.
    if (event.key === 'Enter' && !moving) return;
    if (
      layout === 'list' &&
      moving &&
      (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
      stepAdjacentStatus(transfer, issueKey, statuses, event.key)
    ) {
      event.preventDefault();
      return;
    }
    if (transfer.api.transfer.keydown(event.nativeEvent, issueKey))
      event.preventDefault();
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (!transfer) return;
    const start = (down: globalThis.PointerEvent) =>
      transfer.api.pointerdown(down, issueKey);
    // A finger picks an item up only after a hold, so a swipe still scrolls.
    if (event.pointerType === 'touch') holdToDrag(event.nativeEvent, start);
    else start(event.nativeEvent);
  };

  return {
    editable: transfer !== null,
    moving: Boolean(moving),
    dragging: Boolean(dragging),
    bind,
    onKeyDown: transfer ? onKeyDown : undefined,
    onPointerDown: transfer ? onPointerDown : undefined,
  };
}
