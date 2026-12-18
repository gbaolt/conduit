import {
  type ChangeDetails,
  createChange,
  definePrimitive,
  dispatch,
  type PrimitiveContext,
} from '@ui-sdk/core';

/**
 * A rich text editor whose value is Markdown. The editor itself, such as Lexical, holds the text: it passes
 * `value` in after every edit and applies what `onValueChange` and `onAppend` ask for.
 */
export type MarkdownDocumentOptions = {
  value: string;
  readOnly?: boolean;
  onAppend?: (markdown: string, details: ChangeDetails<'append'>) => void;
};

export type MarkdownEditorOptions = MarkdownDocumentOptions & {
  onValueChange?: (value: string, details: ChangeDetails<'imperative'>) => void;
};

const state = (options: MarkdownDocumentOptions) => ({
  value: options.value,
  readOnly: options.readOnly ?? false,
});

function appender(
  context: PrimitiveContext<
    MarkdownDocumentOptions,
    ReturnType<typeof state>,
    string
  >
) {
  return (markdown: string) => {
    if (context.store.get().readOnly) throw new Error('It is read-only.');
    if (!markdown.trim()) throw new Error('There is no Markdown to append.');
    if (dispatch(context, 'onAppend', markdown, { reason: 'append' })) {
      throw new Error('The editor refused the text.');
    }
  };
}

/** A person's own draft, such as a message: an agent may replace it, clear it, or add to its end. */
export const markdownEditor = definePrimitive({
  name: 'markdown-editor',
  options: {
    value: 'string',
    readOnly: 'boolean',
    onValueChange: 'callback',
    onAppend: 'callback',
  },
  controlled: ['value'],
  state: (options: MarkdownEditorOptions) => state(options),
  sync: state,
  api: (context) => {
    const change = createChange(context);
    const set = (value: string) => {
      if (context.store.get().readOnly) throw new Error('It is read-only.');
      change('value', value, { reason: 'imperative' });
    };
    return {
      setValue: (markdown: string) => set(markdown),
      clear: () => set(''),
      append: appender(context),
    };
  },
  slots: (slot) => ({
    root: slot({ role: 'group' }),
  }),
  agent: { actions: ['setValue', 'clear', 'append'] },
});

/**
 * A document other people edit at the same time, such as a live canvas. An agent only adds to its end, since
 * replacing it would overwrite what someone else is typing.
 */
export const markdownDocument = definePrimitive({
  name: 'markdown-document',
  options: { value: 'string', readOnly: 'boolean', onAppend: 'callback' },
  controlled: ['value'],
  state,
  sync: state,
  api: (context) => ({ append: appender(context) }),
  slots: (slot) => ({
    root: slot({ role: 'group' }),
  }),
  agent: { actions: ['append'] },
});
