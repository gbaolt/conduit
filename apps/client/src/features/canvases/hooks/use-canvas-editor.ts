import type { CanvasDocument } from '@conduit/contract';
import { buildEditorFromExtensions } from '@lexical/extension';
import { ReactExtension } from '@lexical/react/ReactExtension';
import { ReactProviderExtension } from '@lexical/react/ReactProviderExtension';
import { configExtension } from 'lexical';
import { useCallback, useEffect, useState } from 'react';

import { createCanvasExtension } from '../lib/canvas-extension';
import { disposedEditors } from '../lib/disposed-editors';

// The plugins render around the editable, so the extension does not render its own.
function buildCanvasEditor(
  canvas: CanvasDocument,
  names: ReadonlyMap<string, string>
) {
  return buildEditorFromExtensions(
    ReactProviderExtension,
    configExtension(ReactExtension, { contentEditable: null }),
    createCanvasExtension(canvas, names, { collaborative: true })
  );
}

/** The live canvas editor, disposed on unmount. `rebuild` swaps in a fresh one, which remounts the live binding. */
export function useCanvasEditor(
  canvas: CanvasDocument,
  names: ReadonlyMap<string, string>
) {
  const [editor, setEditor] = useState(() => buildCanvasEditor(canvas, names));

  useEffect(() => {
    if (disposedEditors.has(editor)) {
      setEditor(buildCanvasEditor(canvas, names));
      return;
    }
    return () => {
      editor.dispose();
      disposedEditors.add(editor);
    };
  }, [editor, canvas, names]);

  const rebuild = useCallback(
    () => setEditor(buildCanvasEditor(canvas, names)),
    [canvas, names]
  );

  return [editor, rebuild] as const;
}
