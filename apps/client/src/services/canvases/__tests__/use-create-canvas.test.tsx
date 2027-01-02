// @vitest-environment jsdom
import { ORPCError } from '@orpc/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

import type * as orpcModule from '@/lib/orpc';

const { create } = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('@/lib/orpc', async (importOriginal) => {
  const { orpc } = await importOriginal<typeof orpcModule>();
  vi.spyOn(orpc.canvases.create, 'mutationOptions').mockImplementation(
    (options) => ({ ...options, mutationFn: create }) as never
  );
  return { client: {}, orpc };
});

import { roomQuery } from '@/services/rooms/queries';

import { useCreateCanvas } from '../hooks';

it.each([
  ['FORBIDDEN', true],
  ['CHANNEL_ARCHIVED', true],
  ['INTERNAL_SERVER_ERROR', false],
])('after %s, rereads the room: %s', async (code, rereads) => {
  create.mockRejectedValue(
    Object.assign(new ORPCError(code), {
      defined: code !== 'INTERNAL_SERVER_ERROR',
    })
  );
  const queryClient = new QueryClient();
  const { queryKey } = roomQuery('r1');
  queryClient.setQueryData(queryKey, {} as never);
  const { result } = renderHook(() => useCreateCanvas(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });

  await act(() =>
    result.current.mutateAsync({ roomId: 'r1' }).catch(() => undefined)
  );

  expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(rereads);
});
