import type { Issue, IssueEvent, Room, RoomMember } from '@conduit/contract';
import { ORPCError } from '@orpc/client';
import { act } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { vi } from 'vitest';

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
  assigneeId: 'user-2',
  dueDate: '2026-12-18',
  labels: [{ id: 'l1', name: 'Bug', color: '#ef4444' }],
  creatorId: 'user-1',
  rootId: 'root-1',
  sourceMessageId: null,
  revision: 3,
  createdAt: date,
  updatedAt: date,
  ...overrides,
});

const room = {
  id: 'room-1',
  name: 'engineering',
  kind: 'channel',
  visibility: 'public',
  permissions: { post: 'everyone', reply: 'everyone' },
  isDefault: false,
  archivedAt: null,
  membership: { role: 'member' },
} as Room;

export const state = {
  room,
  prefix: 'ENG' as string | null,
  issues: [] as Issue[],
  history: [] as IssueEvent[],
  listError: false,
  replyCount: 4,
  members: [
    { userId: 'user-2', name: 'Maya Chen', email: 'm@x.dev', image: null },
  ] as RoomMember[],
};

export const update = vi.fn();
export const remove = vi.fn();

export function resetState() {
  state.room = room;
  state.prefix = 'ENG';
  state.issues = [
    issue({}),
    issue({
      id: 'id-2',
      number: 2,
      key: 'ENG-2',
      title: 'Write docs',
      status: 'TODO',
      assigneeId: null,
      dueDate: null,
      labels: [],
    }),
    issue({
      id: 'id-3',
      number: 3,
      key: 'ENG-3',
      title: 'Ship',
      status: 'DONE',
    }),
  ];
  state.history = [];
  state.listError = false;
  state.replyCount = 4;
  update.mockReset();
  remove.mockReset();
}

const infinite = <T,>(key: unknown[], page: () => Promise<T>) => ({
  queryKey: key,
  queryFn: page,
  initialPageParam: undefined,
  getNextPageParam: () => undefined,
});

/** Replaces the oRPC-backed query factories, which need a server, with ones that read `state`. */
export const queriesMock = () => ({
  roomIssuesQuery: (roomId: string) =>
    infinite(['issues', roomId], async () => {
      if (state.listError) throw new Error('offline');
      return { issues: state.issues, nextCursor: null };
    }),
  issueHistoryQuery: (id: string) =>
    infinite(['history', id], async () => ({
      events: state.history,
      nextCursor: null,
    })),
  issueQuery: (key: string) => ({
    queryKey: ['issue', key],
    retry: false,
    queryFn: async () => {
      const found = state.issues.find((each) => each.key === key);
      if (!found) throw new ORPCError('NOT_FOUND');
      return found;
    },
  }),
  flattenIssues: (data?: { pages: { issues: Issue[] }[] }) =>
    data?.pages.flatMap((page) => page.issues) ?? [],
});

export const servicesMock = {
  rooms: () => ({
    roomQuery: (id: string) => ({
      queryKey: ['room', id],
      queryFn: async () =>
        id === 'dm-1' ? { ...state.room, id, kind: 'dm' } : state.room,
    }),
    roomMembersQuery: () => ({
      queryKey: ['members'],
      queryFn: async () => state.members,
    }),
  }),
  tabs: () => ({
    roomTabsQuery: () => ({
      queryKey: ['tabs'],
      queryFn: async () => ({ issuePrefix: state.prefix }),
    }),
  }),
  messages: () => ({
    threadRootQuery: (id: string) => ({
      queryKey: ['root', id],
      queryFn: async () =>
        id === 'msg-1'
          ? { id, roomId: 'dm-1', parentId: 'parent-1' }
          : { replyCount: state.replyCount },
    }),
  }),
  hooks: () => ({
    useUpdateIssue: () => ({ mutate: update }),
    useDeleteIssue: () => ({ mutate: remove, isPending: false }),
  }),
};

export const agent = createAgent({ allow: () => true });
export const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 20)));

export const visibleEntries = (snapshot: ReturnType<typeof agent.snapshot>) =>
  snapshot.filter(
    (entry) =>
      !entry.offPage &&
      entry.component !== 'more' &&
      entry.component !== 'closed'
  );
