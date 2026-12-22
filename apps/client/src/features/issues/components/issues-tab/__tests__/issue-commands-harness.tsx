import type { Issue, Room, RoomMember } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';

import { stubPointerApis } from '@/lib/__tests__/pointer';

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

const date = new Date('2026-12-18T10:32:00Z');

export const issue = (overrides: Partial<Issue>): Issue => ({
  id: 'id-1',
  roomId: 'room-1',
  number: 1,
  key: 'ENG-1',
  title: 'Fix login',
  description: '',
  status: 'IN_PROGRESS',
  priority: 'HIGH',
  assigneeId: null,
  dueDate: null,
  labels: [],
  creatorId: 'user-1',
  rootId: 'root-1',
  sourceMessageId: null,
  revision: 3,
  createdAt: date,
  updatedAt: date,
  ...overrides,
});

/** ENG-1 in progress, ENG-2 todo, ENG-3 done: Backlog and Canceled start empty. */
export const threeIssues = () => [
  issue({ labels: [{ id: 'l1', name: 'Bug', color: '#ef4444' }] }),
  issue({
    id: 'id-2',
    number: 2,
    key: 'ENG-2',
    title: 'Write docs',
    status: 'TODO',
  }),
  issue({ id: 'id-3', number: 3, key: 'ENG-3', title: 'Ship', status: 'DONE' }),
];

const baseRoom = {
  id: 'room-1',
  name: 'engineering',
  kind: 'channel',
  visibility: 'public',
  permissions: { post: 'everyone', reply: 'everyone' },
  isDefault: false,
  archivedAt: null,
  membership: { role: 'member' },
} as unknown as Room;

export const state = {
  room: baseRoom,
  roomFetches: 0,
  members: [
    { userId: 'user-2', name: 'Maya Chen', email: 'm@x.dev', image: null },
  ] as RoomMember[],
  issues: [] as Issue[],
};

export const mutate = vi.fn();

export function resetHarness() {
  state.room = baseRoom;
  state.roomFetches = 0;
  state.issues = threeIssues();
  mutate.mockReset();
  mutate.mockResolvedValue(undefined);
}

/** A refused save, as `conflictOf` reads it: the winning issue rides on the error. */
export const conflictError = (current: Issue) =>
  Object.assign(new Error('Someone changed this issue.'), { current });

export const mocks = {
  hooks: () => ({
    useUpdateIssue: () => ({ mutate, mutateAsync: mutate }),
    conflictOf: (error: unknown) =>
      error instanceof Error && 'current' in error
        ? (error.current as Issue)
        : null,
  }),
  queries: () => ({
    roomIssuesQuery: (roomId: string) => ({
      queryKey: ['issues', roomId],
      queryFn: async () => ({ issues: state.issues, nextCursor: null }),
      initialPageParam: undefined,
      getNextPageParam: () => undefined,
    }),
    flattenIssues: (data?: { pages: { issues: Issue[] }[] }) =>
      data?.pages.flatMap((page) => page.issues) ?? [],
  }),
  rooms: () => ({
    roomQuery: (id: string) => ({
      queryKey: ['room', id],
      queryFn: async () => {
        state.roomFetches += 1;
        return state.room;
      },
    }),
    roomMembersQuery: () => ({
      queryKey: ['room-members'],
      queryFn: async () => state.members,
    }),
  }),
  workspaces: () => ({
    membersQuery: {
      queryKey: ['workspace-members'],
      queryFn: async () =>
        state.members.map((member) => ({ ...member, status: 'active' })),
    },
  }),
  role: () => ({ useWorkspaceRole: () => 'member' }),
};

export const settle = (ms = 40) =>
  act(() => new Promise((resolve) => setTimeout(resolve, ms)));

/** Renders `view(issues)` and lets a test swap the issues, as the cache does after a save. */
export async function renderWith(view: (issues: Issue[]) => ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrap = (issues: Issue[]) => (
    <QueryClientProvider client={client}>{view(issues)}</QueryClientProvider>
  );
  const result = render(wrap(state.issues));
  await settle();
  return {
    ...result,
    /** Swaps the issues at once, as the optimistic cache update in `useUpdateIssue` does while a save starts. */
    rerenderNow: (issues: Issue[]) => {
      state.issues = issues;
      result.rerender(wrap(issues));
    },
    rerenderWith: async (issues: Issue[]) => {
      state.issues = issues;
      result.rerender(wrap(issues));
      await settle();
    },
  };
}

export const card = (key: string) =>
  document.querySelector<HTMLElement>(
    `[data-issue-key="${key}"]:not([data-drag-preview])`
  )!;

export const focusedKey = () =>
  (document.activeElement as HTMLElement | null)?.dataset.issueKey;

export async function press(
  target: HTMLElement,
  key: string,
  modifiers: {
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
  } = {}
) {
  target.focus();
  const notPrevented = fireEvent.keyDown(target, {
    key,
    code: key === ' ' ? 'Space' : key,
    ...modifiers,
  });
  await settle();
  return notPrevented;
}

const COLUMN_WIDTH = 200;
const columnOrder = ['BACKLOG', 'TODO', 'IN_PROGRESS', 'DONE', 'CANCELED'];

const rect = (x: number, y: number, width: number, height: number) =>
  ({
    x,
    y,
    left: x,
    top: y,
    width,
    height,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({}),
  }) as DOMRect;

function boardRect(el: Element) {
  if (el.closest('[data-drag-preview]')) return rect(0, 0, 0, 0);
  const column = el.closest('[data-issue-column]');
  if (!column) return rect(0, 0, 0, 0);
  const x =
    columnOrder.indexOf(column.getAttribute('data-issue-column')!) *
    COLUMN_WIDTH;
  if (el === column) return rect(x, 0, COLUMN_WIDTH - 20, 600);
  if (!el.hasAttribute('data-issue-key')) return rect(0, 0, 0, 0);
  const index = [...column.querySelectorAll('[data-issue-key]')].indexOf(el);
  return rect(x, 60 + index * 60, COLUMN_WIDTH - 20, 50);
}

/** jsdom lays nothing out: columns sit side by side, 200px apart, and cards stack 60px apart inside them. */
export function stubBoardLayout() {
  stubPointerApis(({ x, y }) =>
    [...document.querySelectorAll('[data-issue-column],[data-issue-key]')]
      .filter((el) => {
        const box = boardRect(el);
        return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
      })
      .reverse()
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function getBoundingClientRect(this: Element) {
      return boardRect(this);
    }
  );
}

/** The middle of a column's empty space, below its cards. */
export const columnPoint = (status: string) => ({
  x: columnOrder.indexOf(status) * COLUMN_WIDTH + 90,
  y: 500,
});

const listGroupOrder = ['IN_PROGRESS', 'TODO', 'BACKLOG', 'DONE', 'CANCELED'];
const LIST_GROUP_HEIGHT = 200;

function listRect(el: Element) {
  if (el.closest('[data-drag-preview]')) return rect(0, 0, 0, 0);
  const group = el.closest('[data-issue-group]');
  if (!group) return rect(0, 0, 0, 0);
  const status = group.getAttribute('data-issue-group')!;
  const y = listGroupOrder.indexOf(status) * LIST_GROUP_HEIGHT;
  if (el === group) return rect(0, y, 600, LIST_GROUP_HEIGHT - 10);
  if (!el.hasAttribute('data-issue-key')) return rect(0, 0, 0, 0);
  const index = [...group.querySelectorAll('[data-issue-key]')].indexOf(el);
  return rect(0, y + 40 + index * 44, 600, 40);
}

/** jsdom lays nothing out: list status groups stack vertically 200px apart, and rows stack 44px apart inside them. */
export function stubListLayout() {
  stubPointerApis(({ x, y }) =>
    [...document.querySelectorAll('[data-issue-group],[data-issue-key]')]
      .filter((el) => {
        const box = listRect(el);
        return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
      })
      .reverse()
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function getBoundingClientRect(this: Element) {
      return listRect(this);
    }
  );
}

/** The bottom of a list status group, below its rows (or inside an empty group). */
export const listGroupPoint = (status: string) => ({
  x: 120,
  y: listGroupOrder.indexOf(status) * LIST_GROUP_HEIGHT + 160,
});
