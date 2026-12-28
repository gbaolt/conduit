import type { LexicalEditor } from 'lexical';

/** Editors whose next commit replaces the whole document. */
const replacing = new WeakSet<LexicalEditor>();

export const markReplacement = (editor: LexicalEditor) => {
  replacing.add(editor);
};

/** Whether the commit an editor is making replaces the whole document. True once for each replacement. */
export const takeReplacement = (editor: LexicalEditor) =>
  replacing.delete(editor);
