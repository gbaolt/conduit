// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { Composer } from '@/components/composer/composer';

afterEach(cleanup);

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve)));

const send = () => screen.queryByRole('button', { name: 'Send message' });

test('a collapsible composer is one line until focused, and collapses again when left empty', async () => {
  render(<Composer placeholder="Reply…" collapsible onSubmit={vi.fn()} />);
  await settle();

  const editable = screen.getByRole('textbox', { name: 'Reply…' });
  expect(send()).toBeNull();
  expect(screen.queryByRole('button', { name: 'Formatting' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Bold' })).toBeNull();

  fireEvent.focus(editable);
  await settle();
  expect(send()).toBeTruthy();
  // Formatting stays behind its toggle.
  expect(
    screen
      .getByRole('button', { name: 'Formatting' })
      .getAttribute('aria-pressed')
  ).toBe('false');
  expect(screen.queryByRole('button', { name: 'Bold' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Formatting' }));
  expect(screen.getByRole('button', { name: 'Bold' })).toBeTruthy();

  fireEvent.blur(editable);
  await settle();
  expect(send()).toBeNull();
  expect(screen.queryByRole('button', { name: 'Bold' })).toBeNull();
});

test('a saved draft keeps a collapsible composer open', async () => {
  render(
    <Composer
      placeholder="Reply…"
      collapsible
      initialMarkdown="Half a thought"
      onSubmit={vi.fn()}
    />
  );
  await settle();

  expect(send()).toBeTruthy();
});

test('a composer that is not collapsible always shows its bar', async () => {
  render(<Composer placeholder="Message #general" onSubmit={vi.fn()} />);
  await settle();

  expect(send()).toBeTruthy();
});
