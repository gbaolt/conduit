// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { useDraft } from '../hooks';
import { draftQuery } from '../queries';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.restoreAllMocks();
});

it('starts a remounted thread composer from the text typed after the cached read, not the cached draft', async () => {
  localStorage.setItem('conduit.device-id', 'this-browser');
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => Response.json({}));
  // The app keeps queries fresh for a minute, so a composer that remounts reads its predecessor's cache.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  });
  const readAt = Date.now() - 5_000;
  queryClient.setQueryData(
    draftQuery('room', 'root').queryKey,
    { body: 'Older saved draft', deviceId: 'other-browser', revision: 1 },
    { updatedAt: readAt }
  );
  // The first composer typed after that read, and the server confirmed the save.
  sessionStorage.setItem(
    'conduit.unsent-draft:room:root',
    JSON.stringify({
      body: 'Unsent reply typed at 1440 px',
      revision: Date.now() - 1_500,
      confirmed: true,
    })
  );
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  const { result } = renderHook(() => useDraft('room', 'root'), { wrapper });

  await waitFor(() =>
    expect(result.current).toBe('Unsent reply typed at 1440 px')
  );
  expect(fetchSpy).not.toHaveBeenCalled();
});
