import {
  type CanvasActivityRow,
  CanvasActivityRowSchema,
} from '@conduit/contract';
import { useRef } from 'react';

import { useLiveRows } from '@/services/messages/live';

export function useCanvasRevision(
  canvasId: string,
  revision: keyof CanvasActivityRow,
  onRevision: () => void
) {
  const seen = useRef<{ canvasId: string; value: number } | null>(null);

  useLiveRows(
    { kind: 'canvasActivity', canvasId },
    CanvasActivityRowSchema,
    ([row]) => {
      if (!row) return;
      const value = row[revision];
      if (seen.current?.canvasId === canvasId && seen.current.value === value)
        return;
      seen.current = { canvasId, value };
      onRevision();
    }
  );
}
