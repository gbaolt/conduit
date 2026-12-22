// @vitest-environment jsdom
import { Input } from '@conduit/ui/components/input';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { type ReactNode, Suspense, use } from 'react';
import { afterEach, expect, it } from 'vitest';

import { SidePanel, SidePanelLayout, useSidePanelCovered } from '../side-panel';

afterEach(cleanup);

function Loading({ until }: { until: Promise<void> | null }): ReactNode {
  if (until) use(until);
  return null;
}

function Panel({ name }: { name: string }) {
  return (
    <Input
      aria-label={name}
      data-covered={useSidePanelCovered() || undefined}
    />
  );
}

/** The one panel in front. */
const front = () => {
  const shown = screen
    .getAllByRole('textbox')
    .filter((panel) => !panel.dataset.covered);
  expect(shown).toHaveLength(1);
  return shown[0]!.getAttribute('aria-label');
};

type Open = { ask?: boolean; profile?: boolean; loading?: Promise<void> };

const tree = ({ ask, profile, loading }: Open) => (
  <SidePanelLayout>
    {ask && (
      <SidePanel>
        <Panel name="Ask" />
      </SidePanel>
    )}
    <Suspense fallback={null}>
      <SidePanel under="profile">
        <Panel name="Thread" />
      </SidePanel>
      <Loading until={loading ?? null} />
    </Suspense>
    {profile && (
      <SidePanel name="profile">
        <Panel name="Profile" />
      </SidePanel>
    )}
  </SidePanelLayout>
);

it('keeps what was typed in a panel while another covers it', () => {
  const { rerender } = render(tree({}));
  fireEvent.change(screen.getByLabelText('Thread'), {
    target: { value: 'Half an edit' },
  });

  rerender(tree({ profile: true }));
  expect(front()).toBe('Profile');

  rerender(tree({}));
  expect(front()).toBe('Thread');
  expect(screen.getByLabelText<HTMLInputElement>('Thread').value).toBe(
    'Half an edit'
  );
});

it.each([
  { name: 'alone', ask: false },
  { name: 'over Ask', ask: true },
])(
  'keeps a thread $name just under the profile after its page reloads content',
  async ({ ask }) => {
    let finish = () => {};
    const loading = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { rerender } = render(tree({ ask }));
    expect(front()).toBe('Thread');

    rerender(tree({ ask, profile: true }));
    await act(async () => rerender(tree({ ask, profile: true, loading })));
    await act(async () => finish());
    expect(front()).toBe('Profile');

    rerender(tree({ ask }));
    expect(front()).toBe('Thread');
  }
);
