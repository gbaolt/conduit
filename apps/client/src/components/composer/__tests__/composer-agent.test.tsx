// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { Composer } from '@/components/composer/composer';

let approve = false;
declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

const agent = createAgent({ allow: (step) => !step.confirm || approve });
const onSubmit = vi.fn();

const visible = () =>
  agent
    .snapshot()
    .filter(
      (entry) =>
        !entry.offPage &&
        entry.component !== 'more' &&
        entry.component !== 'closed'
    );

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve)));

beforeEach(() => {
  approve = false;
  onSubmit.mockClear();
});

afterEach(cleanup);

test('the composer shows in the snapshot by its label, with its actions', async () => {
  render(
    <Composer
      placeholder="Message #general"
      submitConfirm="Sends the message to #general"
      onSubmit={onSubmit}
    />
  );
  await settle();

  const entries = visible();
  for (const entry of entries) {
    expect(
      entry.label,
      `${entry.component} ${entry.ref} has no name`
    ).toBeTruthy();
  }
  const composer = entries.find((entry) => entry.label === 'Message #general');
  expect(composer).toMatchObject({
    component: 'markdown-editor',
    actions: ['setValue', 'clear', 'append'],
    value: '',
  });
  expect(entries.find((entry) => entry.label === 'Send message')).toMatchObject(
    { confirm: 'Sends the message to #general' }
  );
});

test('setValue then Send submits the Markdown once the person approves', async () => {
  render(
    <Composer
      placeholder="Message #general"
      submitConfirm="Sends the message to #general"
      onSubmit={onSubmit}
    />
  );
  await settle();

  const fill = await agent.act({
    steps: [
      { ref: 'Message #general', action: 'setValue', args: ['Ship **today**'] },
      { ref: 'Message #general', action: 'append', args: ['- one\n- two'] },
    ],
  });
  expect(fill.ok, fill.error?.message).toBe(true);
  expect(
    screen.getByRole('textbox', { name: 'Message #general' }).textContent
  ).toContain('Ship today');

  const send = { steps: [{ ref: 'Send message', action: 'press' }] };
  const refused = await agent.act(send);
  expect(refused.ok).toBe(false);
  expect(refused.error?.message).toContain('Sends the message to #general');
  expect(onSubmit).not.toHaveBeenCalled();

  approve = true;
  const sent = await agent.act(send);
  expect(sent.ok, sent.error?.message).toBe(true);
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith(
    'Ship **today**\n\n- one\n- two'
  );
  expect(
    visible().find((entry) => entry.label === 'Message #general')
  ).toMatchObject({
    value: '',
  });
});

test('clear empties the draft, which leaves Send with nothing to press', async () => {
  render(
    <Composer
      placeholder="Message #general"
      initialMarkdown="Draft"
      onSubmit={onSubmit}
    />
  );
  await settle();

  const result = await agent.act({
    steps: [
      { ref: 'Message #general', action: 'clear' },
      { ref: 'Send message', action: 'press' },
    ],
  });
  expect(result.ok).toBe(false);
  expect(result.steps[0]?.changes).toEqual([
    expect.objectContaining({ key: 'value', value: '' }),
  ]);
  expect(onSubmit).not.toHaveBeenCalled();
});

test('editing a sent message saves through Save, which needs a person too', async () => {
  render(
    <Composer
      placeholder="Edit message"
      initialMarkdown="Old text"
      mode="save"
      onCancel={() => {}}
      onSubmit={onSubmit}
    />
  );
  await settle();

  const steps = [
    { ref: 'Edit message', action: 'setValue', args: ['New text'] },
    { ref: 'Save', action: 'press' },
  ];
  expect((await agent.act({ steps })).ok).toBe(false);
  expect(onSubmit).not.toHaveBeenCalled();

  approve = true;
  const saved = await agent.act({ steps });
  expect(saved.ok, saved.error?.message).toBe(true);
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith('New text');
});

test('the app sees the change as the agent’s', async () => {
  const seen: string[] = [];
  render(
    <Composer
      placeholder="Message #general"
      onSubmit={onSubmit}
      onChange={(markdown) => seen.push(markdown)}
    />
  );
  await settle();

  const result = await agent.act({
    steps: [{ ref: 'Message #general', action: 'setValue', args: ['Hi'] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(seen.at(-1)).toBe('Hi');
});
