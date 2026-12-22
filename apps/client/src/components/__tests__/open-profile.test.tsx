// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, expect, it } from 'vitest';

import { OpenProfileProvider, useOpenProfile } from '../open-profile';

afterEach(cleanup);

it('hands memoized rows one opener for the life of the app', async () => {
  const seen = new Set<unknown>();
  let open: (userId: string) => void = () => {};
  function Reader() {
    const openProfile = useOpenProfile()!;
    seen.add(openProfile);
    open = openProfile;
    return null;
  }
  render(
    <NuqsTestingAdapter hasMemory>
      <OpenProfileProvider>
        <Reader />
      </OpenProfileProvider>
    </NuqsTestingAdapter>
  );

  await act(async () => open('nina'));
  await act(async () => open('eli'));

  expect(seen.size).toBe(1);
});
