'use client';

import {
  markdownDocument,
  markdownEditor,
} from '@conduit/ui/lib/markdown-editor';
import { createParts } from '@ui-sdk/react/primitive';

const { Root: MarkdownEditor } = createParts(markdownEditor, { root: 'div' });
const { Root: MarkdownDocument } = createParts(markdownDocument, {
  root: 'div',
});

export { MarkdownDocument, MarkdownEditor };
