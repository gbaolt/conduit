import type { LexicalEditorWithDispose } from 'lexical';

/** Every effect cleanup disposes its editor, and a disposed editor ignores typing, so a remount builds a new one. */
export const disposedEditors = new WeakSet<LexicalEditorWithDispose>();
