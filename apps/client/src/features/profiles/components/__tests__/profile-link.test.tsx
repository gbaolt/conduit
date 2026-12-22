// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Route } from 'next';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { ProfileLink } from '../profile-link';

vi.mock('next/navigation', () => ({ usePathname: () => '/files' }));
vi.mock('next/link', () => ({
  default: ({
    onNavigate,
    ...props
  }: ComponentProps<'a'> & {
    onNavigate: (event: { preventDefault: () => void }) => void;
  }) => (
    <a
      {...props}
      onClick={(event) => {
        event.preventDefault();
        onNavigate({ preventDefault: () => {} });
      }}
    />
  ),
}));

afterEach(cleanup);

it('opens a person’s files without the filters already on the Files page', async () => {
  const onUrlUpdate = vi.fn();
  render(
    <NuqsTestingAdapter
      searchParams="?type=image&q=plan&room=c1&person=me&profile=nina"
      onUrlUpdate={onUrlUpdate}
    >
      <ProfileLink href={'/files?person=nina' as Route}>View all</ProfileLink>
    </NuqsTestingAdapter>
  );

  fireEvent.click(screen.getByRole('link', { name: 'View all' }));

  await vi.waitFor(() => expect(onUrlUpdate).toHaveBeenCalled());
  expect(onUrlUpdate.mock.lastCall![0].queryString).toBe('?person=nina');
});
