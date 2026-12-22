import {
  CreateIssueInputSchema,
  IssueSchema,
  PreviewIssueInputSchema,
} from '@conduit/contract';
import { describe, expect, it, vi } from 'vitest';

import type { IssueRoom, IssuesSession } from '../domain/issues.repository';
import { IssueEventsService } from './issue-events.service';
import { IssuesService } from './issues.service';

const viewer = {
  userId: 'u',
  organizationId: 'o',
  workspaceRole: 'admin',
} as const;
const input = CreateIssueInputSchema.parse({
  roomId: 'r',
  requestKey: 'retry',
  fields: { title: 'First' },
});
const current = IssueSchema.parse({
  ...input.fields,
  id: 'i',
  key: 'ENG-1',
  number: 1,
  roomId: 'r',
  rootId: 'root',
  creatorId: 'u',
  revision: 2,
  createdAt: new Date(),
  updatedAt: new Date(),
  sourceMessageId: 'private',
});
function fixture() {
  const room: IssueRoom = {
    id: 'r',
    prefix: 'ENG',
    layout: { order: [], hidden: [] },
    policy: {
      kind: 'channel',
      visibility: 'private',
      archivedAt: null,
      isDefault: false,
      permissions: {
        post: 'everyone',
        reply: 'everyone',
        tabs: 'everyone',
        mentionEveryone: 'everyone',
      },
      membership: {
        role: 'member',
        starredAt: null,
        sectionId: null,
        notify: null,
        mutedAt: null,
        closedAt: null,
      },
    },
  };
  const tx: IssuesSession = {
    lockOrder: vi.fn(),
    role: async () => 'member',
    room: async () => room,
    find: async () => ({
      issue: current,
      requestHash: 'hash',
      deletedAt: null,
    }),
    // Built from the fakes above, so a test that swaps `find`, `room` or `role` changes writes too.
    loadForWrite: async (scope, id) => {
      const stored = await tx.find(scope, { id });
      if (!stored) return null;
      return {
        stored,
        room: (await tx.room(scope, stored.issue.roomId))!,
        workspaceRole: await tx.role(scope),
      };
    },
    findRequest: async () => null,
    source: async () => ({ id: 'private', roomId: 'source', revision: '1' }),
    redactSources: async (_viewer, issues) =>
      issues.map((issue) => ({ ...issue, sourceMessageId: null })),
    assignable: async () => false,
    enable: vi.fn(),
    list: vi.fn(),
    history: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const events = new IssueEventsService();
  const publish = vi.fn();
  events.subscribe(publish);
  const service = new IssuesService(
    { transaction: (work) => work(tx) },
    events,
    'test-preview-secret'
  );
  return { room, tx, service, publish };
}

describe('IssuesService write policy', () => {
  it('persists and publishes a same-status move without recording position as an issue field', async () => {
    const { service, tx, publish } = fixture();
    const issue = { ...current, rank: 1024, sourceMessageId: null };
    tx.find = async () => ({ issue, requestHash: 'hash', deletedAt: null });
    tx.update = vi.fn(async (_scope, _input, changes) => {
      expect(changes).toEqual({});
      return { ...issue, rank: 0, revision: issue.revision + 1 };
    });
    const input = {
      id: issue.id,
      expectedRevision: issue.revision,
      patch: { status: issue.status, position: { top: true as const } },
    };
    await expect(service.update(viewer, input)).resolves.toMatchObject({
      rank: 0,
      revision: 3,
    });
    expect(tx.update).toHaveBeenCalledWith(expect.anything(), input, {}, issue);
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'updated',
        issueId: issue.id,
        revision: 3,
      })
    );
  });

  it('leaves the revision unchanged for equivalent labels and a former reader already assigned', async () => {
    const { service, tx, publish } = fixture();
    const issue = {
      ...current,
      assigneeId: 'former',
      sourceMessageId: null,
      labels: [
        { id: 'a', name: 'Mobile', color: '#abcdef' },
        { id: 'b', name: 'Web', color: '#123456' },
      ],
    };
    tx.find = async () => ({ issue, requestHash: 'hash', deletedAt: null });
    const patch = {
      assigneeId: 'former',
      labels: [
        { name: 'web', color: '#123456' },
        { name: 'Ｍobile', color: '#ABCDEF' },
      ],
    };
    const edit = { id: issue.id, expectedRevision: issue.revision, patch };
    await expect(service.update(viewer, edit)).resolves.toEqual(issue);
    expect(tx.update).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    await expect(
      service.update(viewer, { ...edit, patch: { assigneeId: 'other' } })
    ).rejects.toMatchObject({ code: 'INVALID_ASSIGNEE' });
  });

  it('uses the current role and post audience even if the session says admin', async () => {
    const { room, service, tx } = fixture();
    room.policy.permissions.post = 'managers';
    await expect(service.create(viewer, input)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(tx.create).not.toHaveBeenCalled();
  });

  it('checks access before returning a redacted conflict and never reapplies the patch', async () => {
    const { room, service, tx, publish } = fixture();
    const stale = { id: 'i', expectedRevision: 1, patch: { title: 'Stale' } };
    await expect(service.update(viewer, stale)).rejects.toMatchObject({
      code: 'ISSUE_CONFLICT',
      data: { current: { ...current, sourceMessageId: null } },
    });
    room.policy.membership = null;
    await expect(service.update(viewer, stale)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: undefined,
    });
    expect(tx.update).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('binds confirmation to the source version, actor, destination and exact draft', async () => {
    const { service, tx } = fixture();
    const draft = PreviewIssueInputSchema.parse({
      roomId: 'r',
      fields: input.fields,
      sourceMessageId: 'private',
    });
    const { confirmation } = await service.preview(viewer, draft);
    const confirmed = { ...input, ...draft, confirmation };
    const denial = { code: 'PREVIEW_REQUIRED' };
    await expect(
      service.create({ ...viewer, userId: 'other' }, confirmed)
    ).rejects.toMatchObject(denial);
    await expect(
      service.create(viewer, { ...confirmed, roomId: 'other' })
    ).rejects.toMatchObject(denial);
    await expect(
      service.create(viewer, {
        ...confirmed,
        fields: { ...input.fields, title: 'Changed' },
      })
    ).rejects.toMatchObject(denial);
    tx.source = async () => ({
      id: 'private',
      roomId: 'source',
      revision: '2',
    });
    await expect(service.create(viewer, confirmed)).rejects.toMatchObject(
      denial
    );
    expect(tx.create).not.toHaveBeenCalled();
  });
});
