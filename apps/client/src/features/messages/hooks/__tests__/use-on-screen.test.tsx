// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SidePanel, SidePanelLayout } from '@/components/side-panel';

import { useOnScreen } from '../use-on-screen';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const Room = () => <p>{useOnScreen() ? 'seen' : 'unseen'}</p>;

const tree = (profile: boolean) => (
  <SidePanelLayout>
    <SidePanel under="profile">
      <Room />
    </SidePanel>
    {profile && <SidePanel name="profile">Profile</SidePanel>}
  </SidePanelLayout>
);

it('counts a room as unseen while another side panel covers it', () => {
  const { rerender } = render(tree(false));
  expect(screen.getByText('seen')).toBeTruthy();

  rerender(tree(true));
  expect(screen.getByText('unseen')).toBeTruthy();

  rerender(tree(false));
  expect(screen.getByText('seen')).toBeTruthy();
});

it('counts a room as unseen while the tab is in the background', () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get');
  visibility.mockReturnValue('visible');
  render(<Room />);
  expect(screen.getByText('seen')).toBeTruthy();

  visibility.mockReturnValue('hidden');
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  expect(screen.getByText('unseen')).toBeTruthy();
});
