// @vitest-environment jsdom
import type { CanvasDocument } from '@conduit/contract';
import { buildEditorFromExtensions } from '@lexical/extension';
import { LexicalExtensionEditorComposer } from '@lexical/react/LexicalExtensionEditorComposer';
import { ReactExtension } from '@lexical/react/ReactExtension';
import { ReactProviderExtension } from '@lexical/react/ReactProviderExtension';
import { act, cleanup, render } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { configExtension } from 'lexical';
import { afterEach, expect, test, vi } from 'vitest';

import {
  canvasMarkdownOf,
  createCanvasExtension,
} from '../../../lib/canvas-extension';
import { CanvasEditorSurface } from '../canvas-editor-surface';

vi.mock('../../canvas-templates', () => ({ CanvasTemplatePicker: () => null }));

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

const agent = createAgent();
const canvas = { title: 'Launch plan' } as CanvasDocument;

afterEach(cleanup);

async function renderCanvas(markdown: string, editable = true) {
  const editor = buildEditorFromExtensions(
    ReactProviderExtension,
    configExtension(ReactExtension, { contentEditable: null }),
    createCanvasExtension({ snapshotJson: null, markdown })
  );
  render(
    <LexicalExtensionEditorComposer initialEditor={editor}>
      <CanvasEditorSurface
        canvas={canvas}
        names={new Map()}
        editable={editable}
        hidden={false}
        ref={null}
      />
    </LexicalExtensionEditorComposer>
  );
  await act(() => new Promise((resolve) => setTimeout(resolve)));
  return editor;
}

const entry = () =>
  agent
    .snapshot()
    .find((item) => !item.offPage && item.label === 'Launch plan');

test('an agent reads the canvas as Markdown and can only append to it', async () => {
  await renderCanvas('# Plan\n\nShip the beta');

  expect(entry()).toMatchObject({
    component: 'markdown-document',
    actions: ['append'],
    value: '# Plan\n\nShip the beta',
  });
});

test('append adds Markdown after the last block and keeps what was there', async () => {
  const editor = await renderCanvas('# Plan\n\nShip the beta');

  const result = await agent.act({
    steps: [
      {
        ref: 'Launch plan',
        action: 'append',
        args: ['## Risks\n\n- Late **reviews**'],
      },
    ],
  });

  expect(result.ok, result.error?.message).toBe(true);
  const expected = '# Plan\n\nShip the beta\n\n## Risks\n\n- Late **reviews**';
  expect(canvasMarkdownOf(editor)).toBe(expected);
  expect(entry()).toMatchObject({ value: expected });
});

test('append to an empty canvas does not leave a blank first line', async () => {
  const editor = await renderCanvas('');

  const result = await agent.act({
    steps: [{ ref: 'Launch plan', action: 'append', args: ['Hello'] }],
  });

  expect(result.ok, result.error?.message).toBe(true);
  expect(canvasMarkdownOf(editor)).toBe('Hello');
});

test('a canvas the person cannot edit offers no actions', async () => {
  const editor = await renderCanvas('Read only', false);

  expect(entry()).toMatchObject({ actions: [], value: 'Read only' });

  const result = await agent.act({
    steps: [{ ref: 'Launch plan', action: 'append', args: ['More'] }],
  });

  expect(result.ok).toBe(false);
  expect(canvasMarkdownOf(editor)).toBe('Read only');
});
