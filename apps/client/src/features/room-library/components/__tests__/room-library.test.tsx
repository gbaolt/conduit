// @vitest-environment jsdom
import type {
  Canvas,
  LibraryItem,
  ListedFile,
  ListRoomLibraryInput,
  ListRoomLibraryOutput,
} from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type InfiniteOptions = {
  input: (cursor: string | undefined) => ListRoomLibraryInput;
  queryKey?: readonly unknown[];
};

const { list } = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock('@/lib/orpc', () => ({
  orpc: {
    roomLibrary: {
      list: {
        infiniteOptions: (options: InfiniteOptions) => ({
          ...options,
          queryFn: ({ pageParam }: { pageParam: string | undefined }) =>
            list(options.input(pageParam)),
        }),
      },
    },
    files: {
      urls: {
        queryOptions: (options: object) => ({
          ...options,
          queryKey: ['file-urls'],
          queryFn: async () => [],
        }),
      },
    },
  },
}));

vi.mock('@/components/file-viewer', () => ({
  FileViewer: ({ file }: { file: ListedFile | null }) =>
    file && <div role="dialog">Viewing {file.name}</div>,
}));

import { RoomLibrary } from '../room-library';

const intersections: IntersectionObserverCallback[] = [];

const sharedAt = new Date('2026-03-04T10:00:00Z');
const sharedBy = { id: 'user-1', name: 'Ada Lovelace' };

const link: LibraryItem = {
  kind: 'link',
  url: 'https://example.com/spec',
  title: 'The spec',
  domain: 'example.com',
  messageId: 'message-1',
  sharedBy,
  sharedAt,
};

const file: LibraryItem = {
  kind: 'file',
  file: {
    id: 'file-1',
    name: 'budget.pdf',
    contentType: 'application/pdf',
    size: 2048,
    width: null,
    height: null,
    messageId: 'message-2',
    parentId: null,
    room: {
      id: 'room-1',
      name: 'design',
      kind: 'channel',
      visibility: 'public',
    },
    uploader: { id: 'user-2', name: 'Grace Hopper', image: null },
    createdAt: sharedAt,
  },
};

const canvas: LibraryItem = {
  kind: 'canvas',
  canvas: {
    id: 'canvas-1',
    organizationId: 'org-1',
    roomId: 'room-1',
    roomKind: 'channel',
    roomName: 'design',
    title: 'Roadmap',
    icon: null,
    coverPreset: null,
    createdById: 'user-1',
    updatedByName: 'Ada Lovelace',
    createdAt: sharedAt,
    updatedAt: sharedAt,
    access: { edit: true, comment: true, manageSharing: true, delete: true },
  } satisfies Canvas,
  sharedBy,
  sharedAt,
};

const page = (
  items: LibraryItem[],
  nextCursor: string | null = null
): ListRoomLibraryOutput => ({ items, nextCursor });

function renderLibrary(onOpenCanvas = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RoomLibrary roomId="room-1" onOpenCanvas={onOpenCanvas} />
    </QueryClientProvider>
  );
  return onOpenCanvas;
}

const lastInput = () => list.mock.calls.at(-1)?.[0];

beforeEach(() => {
  list.mockReset();
  list.mockResolvedValue(page([link, file, canvas]));
  intersections.length = 0;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        intersections.push(callback);
      }
      observe() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('RoomLibrary rows', () => {
  it('shows a link with its title, domain, and a new-tab href', async () => {
    renderLibrary();
    const row = (await screen.findByText('The spec')).closest('a');
    expect(row?.getAttribute('href')).toBe('https://example.com/spec');
    expect(row?.getAttribute('target')).toBe('_blank');
    expect(row?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(row?.textContent).toContain('example.com');
  });

  it('falls back to the url when a link has no title', async () => {
    list.mockResolvedValue(page([{ ...link, kind: 'link', title: null }]));
    renderLibrary();
    expect(await screen.findByText('https://example.com/spec')).toBeTruthy();
  });

  it('says who shared a file and opens it in the viewer', async () => {
    renderLibrary();
    const name = await screen.findByText('budget.pdf');
    expect(screen.getByText(/Shared by Grace Hopper on/)).toBeTruthy();
    fireEvent.click(name);
    expect(await screen.findByText('Viewing budget.pdf')).toBeTruthy();
  });

  it('opens a canvas through onOpenCanvas', async () => {
    const onOpenCanvas = renderLibrary();
    expect(await screen.findByText(/Shared by Ada Lovelace on/)).toBeTruthy();
    fireEvent.click(screen.getByText('Roadmap'));
    expect(onOpenCanvas).toHaveBeenCalledWith('canvas-1');
  });

  it('loads the next page when the end of the list comes into view', async () => {
    list.mockResolvedValueOnce(page([link], 'cursor-2'));
    list.mockResolvedValueOnce(page([file]));
    renderLibrary();
    await screen.findByText('The spec');
    await waitFor(() => expect(intersections.length).toBeGreaterThan(0));
    act(() =>
      intersections.at(-1)?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver
      )
    );
    expect(await screen.findByText('budget.pdf')).toBeTruthy();
    expect(lastInput()).toMatchObject({ cursor: 'cursor-2' });
  });
});

describe('RoomLibrary controls', () => {
  it('asks for the chosen filter and sort', async () => {
    renderLibrary();
    await screen.findByText('The spec');
    expect(lastInput()).toMatchObject({
      roomId: 'room-1',
      filter: 'all',
      sort: 'newest',
    });

    for (const [label, filter] of [
      ['Media', 'media'],
      ['Links', 'links'],
      ['Files', 'files'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      await waitFor(() => expect(lastInput()).toMatchObject({ filter }));
    }

    fireEvent.click(screen.getByRole('combobox', { name: 'Sort by' }));
    const oldest = await screen.findByRole('option', { name: 'Oldest' });
    fireEvent.pointerDown(oldest, { pointerType: 'mouse' });
    fireEvent.click(oldest);
    await waitFor(() =>
      expect(lastInput()).toMatchObject({ filter: 'files', sort: 'oldest' })
    );
  });

  it('sends the search once typing pauses, and clears it on Escape', async () => {
    renderLibrary();
    await screen.findByText('The spec');
    const input = screen.getByRole('searchbox', {
      name: 'Search files and links',
    });
    fireEvent.change(input, { target: { value: 'road' } });
    fireEvent.change(input, { target: { value: 'roadmap' } });
    expect(list.mock.calls.every(([sent]) => sent.query === undefined)).toBe(
      true
    );
    await waitFor(() =>
      expect(lastInput()).toMatchObject({ query: 'roadmap' })
    );
    expect(list.mock.calls.some(([sent]) => sent.query === 'road')).toBe(false);

    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(lastInput().query).toBeUndefined());
  });
});

describe('RoomLibrary states', () => {
  it('words the empty state for each filter and for a search', async () => {
    list.mockResolvedValue(page([]));
    renderLibrary();
    expect(await screen.findByText('Nothing shared yet')).toBeTruthy();

    for (const [label, title] of [
      ['Files', 'No files yet'],
      ['Media', 'No media yet'],
      ['Links', 'No links yet'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      expect(await screen.findByText(title)).toBeTruthy();
    }

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'zzz' },
    });
    expect(await screen.findByText('No results for “zzz”')).toBeTruthy();
    expect(screen.queryByText('No links yet')).toBeNull();
  });

  it('shows an error, never the empty state, when the list fails', async () => {
    list.mockRejectedValue(new Error('down'));
    renderLibrary();
    expect(
      await screen.findByText('Could not load files and links')
    ).toBeTruthy();
    expect(screen.queryByText('Nothing shared yet')).toBeNull();

    list.mockResolvedValue(page([link]));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('The spec')).toBeTruthy();
  });
});
