import {
  type BulkResult,
  canWorkspace,
  skipReason,
  type WorkspaceRole,
} from '@conduit/contract';
import { describe, expect, it, vi } from 'vitest';

import { PrismaService } from '@/infrastructure/database/prisma.service';
import { organizationError } from '@/organizations/domain/organization-errors';
import { runBulk } from '@/organizations/domain/run-bulk';
import {
  WorkspaceMembersRepository,
  type WorkspaceMemberTarget,
} from '@/workspaces/domain/workspace-members.repository';
import type { WorkspaceViewer } from '@/workspaces/domain/workspace-viewer';
import { PrismaWorkspaceMembersRepository } from '@/workspaces/infrastructure/prisma-workspace-members.repository';

import { WorkspaceMembersService } from './workspace-members.service';

type Action = 'deactivate' | 'reactivate';
type Seed = WorkspaceMemberTarget & { organizationId: string };

const ORG = 'org';
const FOREIGN = 'foreign-org';

class FakeMembers extends WorkspaceMembersRepository {
  readonly deactivated = new Set<string>();
  readonly calls = {
    findMember: 0,
    findMembers: 0,
    deactivate: 0,
    reactivate: 0,
    deactivateMany: 0,
    reactivateMany: 0,
  };
  lookupError: unknown = null;
  writeError: unknown = null;

  constructor(
    private readonly rows: Seed[],
    deactivated: string[] = []
  ) {
    super();
    for (const id of deactivated) this.deactivated.add(id);
  }

  private target(organizationId: string, memberId: string) {
    const row = this.rows.find(
      (row) =>
        row.memberId === memberId && row.organizationId === organizationId
    );
    return row
      ? { memberId: row.memberId, userId: row.userId, role: row.role }
      : null;
  }

  private write(apply: () => void) {
    if (this.writeError) return Promise.reject(this.writeError);
    apply();
    return Promise.resolve();
  }

  findRole = vi.fn<WorkspaceMembersRepository['findRole']>();
  findStatus = vi.fn<WorkspaceMembersRepository['findStatus']>();
  count = vi.fn<WorkspaceMembersRepository['count']>();
  list = vi.fn<WorkspaceMembersRepository['list']>();
  isDeactivated = vi.fn<WorkspaceMembersRepository['isDeactivated']>();
  deactivatedOrganizationIds =
    vi.fn<WorkspaceMembersRepository['deactivatedOrganizationIds']>();

  findMember(organizationId: string, memberId: string) {
    this.calls.findMember++;
    if (this.lookupError) return Promise.reject(this.lookupError);
    return Promise.resolve(this.target(organizationId, memberId));
  }

  findMembers(organizationId: string, memberIds: string[]) {
    this.calls.findMembers++;
    if (this.lookupError) return Promise.reject(this.lookupError);
    return Promise.resolve(
      memberIds.flatMap((id) => this.target(organizationId, id) ?? []).reverse()
    );
  }

  deactivate(memberId: string) {
    this.calls.deactivate++;
    return this.write(() => this.deactivated.add(memberId));
  }

  reactivate(memberId: string) {
    this.calls.reactivate++;
    return this.write(() => this.deactivated.delete(memberId));
  }

  deactivateMany(memberIds: string[]) {
    this.calls.deactivateMany++;
    return this.write(() => {
      for (const id of memberIds) this.deactivated.add(id);
    });
  }

  reactivateMany(memberIds: string[]) {
    this.calls.reactivateMany++;
    return this.write(() => {
      for (const id of memberIds) this.deactivated.delete(id);
    });
  }
}

function referenceChangeMany(
  members: WorkspaceMembersRepository,
  viewer: WorkspaceViewer,
  ids: string[],
  action: Action
): Promise<BulkResult> {
  if (!canWorkspace(action, viewer.workspaceRole)) {
    return Promise.reject(organizationError('FORBIDDEN'));
  }
  return runBulk(ids, async (id) => {
    const target = await members.findMember(viewer.organizationId, id);
    if (!target) return 'not_found';
    const reason = skipReason(action, viewer.workspaceRole, {
      role: target.role,
      isSelf: target.userId === viewer.userId,
    });
    if (reason) return reason;
    if (action === 'deactivate') await members.deactivate(id, viewer.userId);
    else await members.reactivate(id);
    return null;
  });
}

const seed = (
  memberId: string,
  role: WorkspaceRole,
  organizationId = ORG
): Seed => ({ memberId, userId: `user-${memberId}`, role, organizationId });

const ROWS = [
  seed('owner', 'owner'),
  seed('owner2', 'owner'),
  seed('admin', 'admin'),
  seed('admin2', 'admin'),
  seed('m1', 'member'),
  seed('m2', 'member'),
  seed('m3', 'member'),
  seed('foreign', 'member', FOREIGN),
];

const viewer = (memberId: string, workspaceRole: WorkspaceRole) => ({
  userId: `user-${memberId}`,
  organizationId: ORG,
  workspaceRole,
});

const run = (
  members: WorkspaceMembersRepository,
  as: WorkspaceViewer,
  ids: string[],
  action: Action
) => {
  const service = new WorkspaceMembersService(members);
  return action === 'deactivate'
    ? service.deactivateMany(as, ids)
    : service.reactivateMany(as, ids);
};

const VIEWERS = [viewer('owner', 'owner'), viewer('admin', 'admin')];
const ID_SETS: Record<string, string[]> = {
  'all done': ['m1', 'm2', 'm3'],
  'owner and self': ['owner', 'admin', 'owner2', 'm1'],
  'not found and foreign': ['unknown', 'foreign', 'm2'],
  duplicates: ['m1', 'm1', 'owner', 'm2', 'owner', 'm1'],
  'mixed order': ['m3', 'unknown', 'admin2', 'owner', 'm1', 'admin', 'm2'],
};
const STATES: Record<string, string[]> = {
  'all active': [],
  'some inactive': ['m1', 'admin2'],
  'all inactive': ['m1', 'm2', 'm3', 'admin2', 'owner2'],
};

describe('WorkspaceMembersService bulk activation', () => {
  const cases = (['deactivate', 'reactivate'] as const).flatMap((action) =>
    VIEWERS.flatMap((as) =>
      Object.entries(ID_SETS).flatMap(([idsName, ids]) =>
        Object.entries(STATES).map(([stateName, state]) => ({
          name: `${action} by ${as.workspaceRole}: ${idsName}, ${stateName}`,
          action,
          as,
          ids,
          state,
        }))
      )
    )
  );

  it.each(cases)(
    'matches the per-id reference: $name',
    async ({ action, as, ids, state }) => {
      const before = new FakeMembers(ROWS, state);
      const after = new FakeMembers(ROWS, state);

      const expected = await referenceChangeMany(before, as, ids, action);
      const actual = await run(after, as, ids, action);

      expect(actual).toEqual(expected);
      expect([...after.deactivated].sort()).toEqual(
        [...before.deactivated].sort()
      );
    }
  );

  it('keeps first-seen order across done and skipped ids', async () => {
    const members = new FakeMembers(ROWS);
    expect(
      await run(
        members,
        viewer('admin', 'admin'),
        ['m3', 'owner', 'm1', 'unknown', 'admin', 'm3', 'm2'],
        'deactivate'
      )
    ).toEqual({
      done: ['m3', 'm1', 'm2'],
      skipped: [
        { id: 'owner', reason: 'owner' },
        { id: 'unknown', reason: 'not_found' },
        { id: 'admin', reason: 'self' },
      ],
    });
  });

  it.each(['deactivate', 'reactivate'] as const)(
    'refuses %s by a plain member before any lookup',
    async (action) => {
      const members = new FakeMembers(ROWS);
      const repository = members;
      const as = viewer('m1', 'member');

      await expect(
        referenceChangeMany(repository, as, ['m2'], action)
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(run(repository, as, ['m2'], action)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      expect(members.calls.findMembers).toBe(0);
      expect(members.calls.deactivateMany + members.calls.reactivateMany).toBe(
        0
      );
    }
  );

  it.each(['deactivate', 'reactivate'] as const)(
    'rejects %s when the lookup fails unexpectedly, like the reference',
    async (action) => {
      const failure = new Error('connection lost');
      const before = new FakeMembers(ROWS);
      const after = new FakeMembers(ROWS);
      before.lookupError = failure;
      after.lookupError = failure;
      const as = viewer('admin', 'admin');

      await expect(
        referenceChangeMany(before, as, ['m1'], action)
      ).rejects.toBe(failure);
      await expect(run(after, as, ['m1'], action)).rejects.toBe(failure);
      expect(after.calls.deactivateMany + after.calls.reactivateMany).toBe(0);
    }
  );

  it.each(['NOT_FOUND', 'FORBIDDEN', 'LAST_OWNER'] as const)(
    'maps a %s lookup error to a skip reason, like the reference',
    async (code) => {
      const before = new FakeMembers(ROWS);
      const after = new FakeMembers(ROWS);
      before.lookupError = organizationError(code);
      after.lookupError = organizationError(code);
      const as = viewer('admin', 'admin');
      const ids = ['m1', 'm2', 'm1'];

      const expected = await referenceChangeMany(before, as, ids, 'deactivate');
      expect(await run(after, as, ids, 'deactivate')).toEqual(expected);
      expect(expected.done).toEqual([]);
      expect(expected.skipped).toHaveLength(2);
    }
  );

  it.each(['deactivate', 'reactivate'] as const)(
    'rejects %s with no result when the batch write fails',
    async (action) => {
      for (const failure of [
        new Error('write failed'),
        organizationError('FORBIDDEN'),
      ]) {
        const members = new FakeMembers(ROWS, ['m1', 'm2']);
        members.writeError = failure;

        await expect(
          run(members, viewer('admin', 'admin'), ['m1', 'm2'], action)
        ).rejects.toBe(failure);
        expect([...members.deactivated].sort()).toEqual(['m1', 'm2']);
      }
    }
  );

  describe.each([1, 50, 100])('with %i targets', (size) => {
    const rows = [
      seed('admin', 'admin'),
      ...Array.from({ length: size }, (_, index) =>
        seed(`member-${index}`, 'member')
      ),
    ];
    const ids = rows.slice(1).map((row) => row.memberId);

    it.each(['deactivate', 'reactivate'] as const)(
      '%s reads once and writes once',
      async (action) => {
        const members = new FakeMembers(
          rows,
          action === 'reactivate' ? ids : []
        );

        const result = await run(
          members,
          viewer('admin', 'admin'),
          ids,
          action
        );

        expect(result.done).toEqual(ids);
        expect(members.calls).toEqual({
          findMember: 0,
          findMembers: 1,
          deactivate: 0,
          reactivate: 0,
          deactivateMany: action === 'deactivate' ? 1 : 0,
          reactivateMany: action === 'reactivate' ? 1 : 0,
        });
      }
    );
  });

  it.each(['deactivate', 'reactivate'] as const)(
    'does not write when every %s target is skipped',
    async (action) => {
      const members = new FakeMembers(ROWS);

      const result = await run(
        members,
        viewer('admin', 'admin'),
        ['owner', 'owner2', 'unknown', 'foreign'],
        action
      );

      expect(result.done).toEqual([]);
      expect(members.calls.findMembers).toBe(1);
      expect(members.calls.deactivateMany + members.calls.reactivateMany).toBe(
        0
      );
    }
  );
});

describe('PrismaWorkspaceMembersRepository bulk writes', () => {
  const prismaDouble = () => {
    const db = new PrismaService();
    const createMany = vi
      .spyOn(db.memberDeactivation, 'createMany')
      .mockResolvedValue({ count: 0 });
    const deleteMany = vi
      .spyOn(db.memberDeactivation, 'deleteMany')
      .mockResolvedValue({ count: 0 });
    return {
      memberDeactivation: { createMany, deleteMany },
      repository: new PrismaWorkspaceMembersRepository(db),
    };
  };

  it('deactivates every member in one insert that skips existing rows', async () => {
    const { memberDeactivation, repository } = prismaDouble();

    await repository.deactivateMany(['a', 'b'], 'actor');

    expect(memberDeactivation.createMany).toHaveBeenCalledTimes(1);
    expect(memberDeactivation.createMany).toHaveBeenCalledWith({
      data: [
        { memberId: 'a', deactivatedById: 'actor' },
        { memberId: 'b', deactivatedById: 'actor' },
      ],
      skipDuplicates: true,
    });
  });

  it('reactivates every member in one delete', async () => {
    const { memberDeactivation, repository } = prismaDouble();

    await repository.reactivateMany(['a', 'b']);

    expect(memberDeactivation.deleteMany).toHaveBeenCalledTimes(1);
    expect(memberDeactivation.deleteMany).toHaveBeenCalledWith({
      where: { memberId: { in: ['a', 'b'] } },
    });
  });
});
