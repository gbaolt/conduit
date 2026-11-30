'use client';

import type { OpenCanvasYjsResult } from '@conduit/contract';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@conduit/ui/components/alert';
import { Button } from '@conduit/ui/components/button';
import { ORPCError } from '@orpc/client';
import { IconAlertTriangle } from '@tabler/icons-react';
import { createContext, type ReactNode, use } from 'react';

import type { CanvasYjsCheckpoint } from '../lib/neon-yjs-provider';

export type CanvasYjsOpening = {
  data: OpenCanvasYjsResult | undefined;
  dataUpdatedAt: number;
  isError: boolean;
  error: Error | null;
  refetch: () => unknown;
};

export type CanvasCollab = {
  checkpoint: CanvasYjsCheckpoint;
  checkpointReadAt: number;
};

const CanvasCollabContext = createContext<CanvasCollab | null>(null);

export function useCanvasCollab() {
  const context = use(CanvasCollabContext);
  if (!context) {
    throw new Error(
      'useCanvasCollab must be used within CanvasCollabProvider.'
    );
  }
  return context;
}

export function CanvasCollabProvider({
  opening,
  fallback,
  children,
}: {
  opening: CanvasYjsOpening;
  fallback: ReactNode;
  children: ReactNode;
}) {
  if (opening.isError) {
    const tooLarge =
      opening.error instanceof ORPCError &&
      opening.error.code === 'CANVAS_YJS_SIZE_LIMIT';
    return (
      <CanvasLiveOpenError
        reason={
          tooLarge
            ? 'This canvas is too large to edit.'
            : 'Check your connection, then try again.'
        }
        onRetry={() => void opening.refetch()}
      />
    );
  }
  if (!opening.data) return fallback;
  return (
    <CanvasCollabContext
      value={{
        checkpoint: opening.data,
        checkpointReadAt: opening.dataUpdatedAt,
      }}
    >
      {children}
    </CanvasCollabContext>
  );
}

export function CanvasLiveOpenError({
  reason,
  onRetry,
}: {
  reason: string;
  onRetry: () => void;
}) {
  return (
    <Alert role="alert" className="ml-8 w-auto">
      <IconAlertTriangle />
      <AlertTitle>Couldn&apos;t open live editing</AlertTitle>
      <AlertDescription>{reason}</AlertDescription>
      <AlertAction>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </AlertAction>
    </Alert>
  );
}
