// @vitest-environment jsdom
import type { Message } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, expect, test, vi } from 'vitest';

import { MessageRow } from '../message-row';

vi.mock('next/navigation', () => ({ usePathname: () => '/channels/room-1' }));
vi.mock('../message-actions', () => ({ MessageActions: () => null }));
vi.mock('../message-reactions', () => ({ MessageReactions: () => null }));

afterEach(cleanup);

const date = new Date('2026-12-18T10:00:00Z');
const message = (patch: Partial<Message>): Message => ({
  id: 'root-1',
  roomId: 'room-1',
  authorId: 'user-1',
  clientId: 'client-1',
  parentId: null,
  issueId: 'issue-1',
  alsoSentToChannel: false,
  body: 'ENG-1 Fix login\nStatus: TODO\nAssignee: Unassigned',
  mentionedUserIds: [],
  mentionsChannel: false,
  mentionsHere: false,
  reactions: {},
  replyCount: 0,
  lastReplyAt: null,
  linkPreview: null,
  files: [],
  pinnedAt: null,
  pinnedById: null,
  editedAt: null,
  deletedAt: null,
  createdAt: date,
  updatedAt: date,
  ...patch,
});

function renderRow(data: Message, cardHiddenFor?: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NuqsTestingAdapter>
        <MessageRow
          message={data}
          author={{ name: 'Maya Chen', image: null }}
          grouped={false}
          viewerId="user-2"
          canPost
          canModerate={false}
          fresh={false}
          focused={false}
          editing={false}
          onEdit={() => {}}
          onStopEditing={() => {}}
          inThread
          cardHiddenFor={cardHiddenFor}
        />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

test('a channel shows the issue card', () => {
  renderRow(message({}));

  expect(
    screen.getByRole('group', { name: 'Issue ENG-1: Fix login' })
  ).toBeTruthy();
  expect(screen.queryByText('Created this issue')).toBeNull();
});

test("the issue's own thread replaces its card with one line", () => {
  renderRow(message({}), 'issue-1');

  expect(screen.queryByRole('group', { name: /^Issue ENG-1/ })).toBeNull();
  expect(screen.getByText('Created this issue')).toBeTruthy();
});

test('a message that is not an issue card keeps its text', () => {
  renderRow(
    message({ id: 'msg-1', issueId: null, body: 'Login fails on Safari' }),
    'issue-1'
  );

  expect(screen.getByText('Login fails on Safari')).toBeTruthy();
  expect(screen.queryByText('Created this issue')).toBeNull();
});
