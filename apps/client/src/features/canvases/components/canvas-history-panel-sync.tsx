'use client';

import { useInvalidateCanvasVersions } from '@/services/canvases/hooks';

import { useCanvasRevision } from '../hooks/use-canvas-revision';

export function CanvasHistoryPanelSync({ canvasId }: { canvasId: string }) {
  const invalidate = useInvalidateCanvasVersions();
  useCanvasRevision(
    canvasId,
    'versionsRevision',
    () => void invalidate({ canvasId })
  );
  return null;
}
