// @vitest-environment jsdom
import { MarkdownEditor } from '@conduit/ui/components/markdown-editor';
import { cleanup, render } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

const agent = createAgent();

afterEach(cleanup);

function Draft({
  refuse = false,
  onDetails,
}: {
  refuse?: boolean;
  onDetails: (details: { reason: string; source: string }) => void;
}) {
  const [value, setValue] = useState('Draft');
  return (
    <MarkdownEditor
      aria-label="Notes"
      value={value}
      onValueChange={(next, details) => {
        onDetails(details);
        if (refuse) details.cancel();
        else setValue(next);
      }}
      onAppend={(more, details) => {
        onDetails(details);
        if (refuse) details.cancel();
        else setValue(`${value}\n\n${more}`);
      }}
    />
  );
}

test('the app sees each change as the agent’s', async () => {
  const onDetails = vi.fn();
  render(<Draft onDetails={onDetails} />);

  const result = await agent.act({
    steps: [
      { ref: 'Notes', action: 'setValue', args: ['One'] },
      { ref: 'Notes', action: 'append', args: ['Two'] },
      { ref: 'Notes', action: 'clear' },
    ],
  });

  expect(result.ok, result.error?.message).toBe(true);
  expect(onDetails.mock.calls.map(([details]) => details)).toEqual([
    expect.objectContaining({ reason: 'imperative', source: 'agent' }),
    expect.objectContaining({ reason: 'append', source: 'agent' }),
    expect.objectContaining({ reason: 'imperative', source: 'agent' }),
  ]);
});

test('a change the app cancels fails the step and keeps the text', async () => {
  render(<Draft refuse onDetails={() => {}} />);

  for (const step of [
    { ref: 'Notes', action: 'setValue', args: ['Other'] },
    { ref: 'Notes', action: 'append', args: ['More'] },
  ]) {
    const result = await agent.act({ steps: [step] });
    expect(result.ok, step.action).toBe(false);
  }
  expect(
    agent.snapshot().find((entry) => !entry.offPage && entry.label === 'Notes')
  ).toMatchObject({ value: 'Draft' });
});

test('append refuses empty Markdown', async () => {
  render(<Draft onDetails={() => {}} />);

  const result = await agent.act({
    steps: [{ ref: 'Notes', action: 'append', args: ['  '] }],
  });

  expect(result.ok).toBe(false);
  expect(result.error?.message).toContain('no Markdown');
});
