// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { IssueDueDatePicker } from '../issue-due-date-picker';
import { IssueLabelsSelect } from '../issue-labels-select';
import { renderWithQuery } from './render';

vi.mock('@/services/issues/queries', () => ({
  roomIssuesQuery: () => ({
    queryKey: ['issues'],
    queryFn: async () => ({
      issues: [{ labels: [{ id: 'l1', name: 'Bug', color: '#ef4444' }] }],
      nextCursor: null,
    }),
    initialPageParam: undefined,
    getNextPageParam: () => undefined,
  }),
  flattenIssues: (data?: { pages: { issues: unknown[] }[] }) =>
    data?.pages.flatMap((page) => page.issues) ?? [],
}));

const agent = createAgent();
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve)));
afterEach(cleanup);

test('Clear sends null for the due date', async () => {
  const onValueChange = vi.fn();
  renderWithQuery(
    <IssueDueDatePicker value="2026-12-18" onValueChange={onValueChange} />
  );
  await settle();

  const result = await agent.act({
    steps: [{ ref: 'Due date', action: 'press', args: ['Clear'] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(onValueChange).toHaveBeenCalledWith(null);
});

function ControlledLabels({
  initial,
  onChange,
}: {
  initial: { name: string; color: string }[];
  onChange: (labels: { name: string; color: string }[]) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <IssueLabelsSelect
      roomId="r"
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

const comboboxRef = () =>
  agent.snapshot().find((entry) => entry.component === 'combobox')!.ref;

test('creating a label adds it with a palette color', async () => {
  const onChange = vi.fn();
  renderWithQuery(<ControlledLabels initial={[]} onChange={onChange} />);
  await settle();

  const ref = comboboxRef();
  const result = await agent.act({
    steps: [
      { ref, action: 'setQuery', args: ['Design'] },
      { ref, action: 'setValue', args: ['Create label \u201cDesign\u201d'] },
    ],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(onChange).toHaveBeenCalledWith([
    { name: 'Design', color: expect.stringMatching(/^#[0-9a-f]{6}$/i) },
  ]);
});

test('a name that already exists is not created again', async () => {
  const onChange = vi.fn();
  renderWithQuery(
    <ControlledLabels
      initial={[{ name: 'Bug', color: '#ef4444' }]}
      onChange={onChange}
    />
  );
  await settle();

  const ref = comboboxRef();
  const result = await agent.act({
    steps: [
      { ref, action: 'setQuery', args: ['bug'] },
      { ref, action: 'setValue', args: ['Create label \u201cbug\u201d'] },
    ],
  });
  expect(result.ok).toBe(false);
  expect(onChange).not.toHaveBeenCalled();
});
