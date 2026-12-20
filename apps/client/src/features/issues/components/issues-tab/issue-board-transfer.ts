'use client';

import type {
  transferLists,
  TransferListsState,
} from '@conduit/ui/lib/transfer';
import type { PrimitiveHandle } from '@ui-sdk/react/primitive';
import { createContext, use, useSyncExternalStore } from 'react';

export type IssueBoardTransfer = PrimitiveHandle<typeof transferLists>;

/** The board's drag behavior. Null on a read-only board, where cards do not move. */
export const IssueBoardTransferContext =
  createContext<IssueBoardTransfer | null>(null);

const subscribeNoop = () => () => {};

export function useIssueBoardTransfer() {
  return use(IssueBoardTransferContext);
}

/** Reads the move in progress, re-rendering only when what `read` returns changes. */
export function useIssueBoardState<T>(
  read: (transfer: IssueBoardTransfer, state: TransferListsState) => T
) {
  const transfer = use(IssueBoardTransferContext);
  return useSyncExternalStore(
    transfer ? transfer.instance.subscribe : subscribeNoop,
    () =>
      transfer
        ? read(transfer, transfer.instance.get() as TransferListsState)
        : undefined,
    () => undefined
  );
}
