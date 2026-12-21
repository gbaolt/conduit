// @vitest-environment jsdom
import { Button } from '@conduit/ui/components/button';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { IssueAssigneeSelect } from '../issue-assignee-select';
import { IssueDueDatePicker } from '../issue-due-date-picker';
import { IssueLabelsSelect } from '../issue-labels-select';
import { renderWithQuery } from './render';

vi.mock('../../issues-tab/use-issue-member', () => ({
  useIssueMembers: () => [{ userId: 'u1', name: 'Mai Tran', image: null }],
}));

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

function AssigneeAndLabels() {
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [labels, setLabels] = useState<{ name: string; color: string }[]>([]);
  return (
    <div>
      <IssueAssigneeSelect
        roomId="r"
        value={assigneeId}
        onValueChange={setAssigneeId}
      />
      <IssueLabelsSelect roomId="r" value={labels} onValueChange={setLabels} />
    </div>
  );
}

const flush = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 30)));

function deferExitAnimation(el: Element) {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  Object.defineProperty(el, 'getAnimations', {
    configurable: true,
    value: () => [{ pending: true, finished }],
  });
  return async () => {
    finish();
    await flush();
  };
}

test('opening Labels right after picking an assignee does not steal focus or close Labels', async () => {
  renderWithQuery(<AssigneeAndLabels />);
  await settle();

  const assigneeTrigger = screen.getByRole('button', { name: 'Assignee' });
  const labelsTrigger = screen.getByRole('button', { name: 'Labels' });

  fireEvent.click(assigneeTrigger);
  await settle();
  expect(assigneeTrigger.getAttribute('aria-expanded')).toBe('true');

  const assigneeContent = screen
    .getByRole('combobox', { name: 'Search assignee' })
    .closest('[data-slot="combobox-content"]')!;
  const finishClose = deferExitAnimation(assigneeContent);

  fireEvent.click(screen.getByRole('option', { name: /Mai Tran/ }));
  await settle();
  expect(assigneeTrigger.getAttribute('aria-expanded')).toBe('false');

  fireEvent.click(labelsTrigger);
  await settle();
  const labelsInput = screen.getByRole('combobox', { name: 'Search labels' });
  labelsInput.focus();
  expect(labelsTrigger.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(labelsInput);

  await finishClose();

  expect(labelsTrigger.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(labelsInput);
});

test('opening Assignee right after closing Labels does not steal focus or close Assignee', async () => {
  renderWithQuery(<AssigneeAndLabels />);
  await settle();

  const assigneeTrigger = screen.getByRole('button', { name: 'Assignee' });
  const labelsTrigger = screen.getByRole('button', { name: 'Labels' });

  fireEvent.click(labelsTrigger);
  await settle();
  expect(labelsTrigger.getAttribute('aria-expanded')).toBe('true');

  const labelsInput = screen.getByRole('combobox', { name: 'Search labels' });
  labelsInput.focus();
  const labelsContent = labelsInput.closest('[data-slot="combobox-content"]')!;
  const finishClose = deferExitAnimation(labelsContent);

  fireEvent.keyDown(labelsInput, { key: 'Escape' });
  await settle();
  expect(labelsTrigger.getAttribute('aria-expanded')).toBe('false');

  fireEvent.click(assigneeTrigger);
  await settle();
  const assigneeInput = screen.getByRole('combobox', {
    name: 'Search assignee',
  });
  assigneeInput.focus();
  expect(assigneeTrigger.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(assigneeInput);

  await finishClose();

  expect(assigneeTrigger.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(assigneeInput);
});

test('Escape and keyboard selection return focus to the trigger when nothing else takes it', async () => {
  renderWithQuery(<AssigneeAndLabels />);
  await settle();

  const assigneeTrigger = screen.getByRole('button', { name: 'Assignee' });
  const labelsTrigger = screen.getByRole('button', { name: 'Labels' });

  // Assignee: Escape returns focus to trigger
  fireEvent.click(assigneeTrigger);
  await settle();
  const assigneeInput = screen.getByRole('combobox', {
    name: 'Search assignee',
  });
  assigneeInput.focus();
  fireEvent.keyDown(assigneeInput, { key: 'Escape' });
  await flush();
  expect(assigneeTrigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(assigneeTrigger);

  // Assignee: keyboard selection returns focus to trigger
  fireEvent.click(assigneeTrigger);
  await settle();
  const assigneeInput2 = screen.getByRole('combobox', {
    name: 'Search assignee',
  });
  assigneeInput2.focus();
  fireEvent.keyDown(assigneeInput2, { key: 'ArrowDown' });
  fireEvent.keyDown(assigneeInput2, { key: 'Enter' });
  await flush();
  expect(assigneeTrigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(assigneeTrigger);

  // Labels: Escape returns focus to trigger even when Assignee held focus before clicking Labels
  fireEvent.click(labelsTrigger);
  await settle();
  const labelsInput = screen.getByRole('combobox', { name: 'Search labels' });
  labelsInput.focus();
  expect(document.activeElement).toBe(labelsInput);
  fireEvent.keyDown(labelsInput, { key: 'Escape' });
  await flush();
  expect(labelsTrigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(labelsTrigger);

  // Labels: keyboard selection + Escape returns focus to trigger
  fireEvent.click(labelsTrigger);
  await settle();
  const labelsInput2 = screen.getByRole('combobox', { name: 'Search labels' });
  labelsInput2.focus();
  fireEvent.keyDown(labelsInput2, { key: 'ArrowDown' });
  fireEvent.keyDown(labelsInput2, { key: 'Enter' });
  await settle();
  expect(labelsTrigger.textContent).toContain('Bug');
  fireEvent.keyDown(labelsInput2, { key: 'Escape' });
  await flush();
  expect(labelsTrigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(labelsTrigger);
});

test('dismissing a combobox by clicking or focusing another control keeps focus on that control', async () => {
  renderWithQuery(
    <div>
      <AssigneeAndLabels />
      <Button type="button">Outside button</Button>
    </div>
  );
  await settle();

  const assigneeTrigger = screen.getByRole('button', { name: 'Assignee' });
  const outsideButton = screen.getByRole('button', { name: 'Outside button' });

  // Outside press
  fireEvent.click(assigneeTrigger);
  await settle();
  expect(assigneeTrigger.getAttribute('aria-expanded')).toBe('true');

  fireEvent.pointerDown(outsideButton);
  outsideButton.focus();
  fireEvent.click(outsideButton);
  await flush();
  expect(assigneeTrigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(outsideButton);

  // Focus out
  fireEvent.click(assigneeTrigger);
  await settle();
  expect(assigneeTrigger.getAttribute('aria-expanded')).toBe('true');
  const assigneeInput = screen.getByRole('combobox', {
    name: 'Search assignee',
  });
  assigneeInput.focus();

  fireEvent.focusOut(assigneeInput, { relatedTarget: outsideButton });
  outsideButton.focus();
  await flush();
  expect(assigneeTrigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(outsideButton);
});
