import {
  type BulkResult,
  canWorkspace,
  type WorkspaceRole,
} from '@conduit/contract';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '@/infrastructure/database/prisma.service';
import { InvitationsRepository } from '@/organizations/domain/invitations.repository';
import { organizationError } from '@/organizations/domain/organization-errors';
import { OrganizationsGateway } from '@/organizations/domain/organizations.gateway';
import { runBulk } from '@/organizations/domain/run-bulk';
import { PrismaInvitationsRepository } from '@/organizations/infrastructure/prisma-invitations.repository';
import { PrismaJoinAccessRepository } from '@/organizations/infrastructure/prisma-join-access.repository';
import { fakeStorage } from '@/storage/testing/fake-object-storage';
import type { WorkspaceViewer } from '@/workspaces/domain/workspace-viewer';
import { PrismaWorkspaceMembersRepository } from '@/workspaces/infrastructure/prisma-workspace-members.repository';

import { OrganizationsService } from './organizations.service';

const ORG = 'org';
const FOREIGN = 'foreign-org';
const NOW = new Date('2026-06-01T12:00:00Z');
const HOUR = 60 * 60 * 1000;

type Status = 'pending' | 'canceled' | 'accepted' | 'rejected';
type Row = {
  id: string;
  organizationId: string;
  status: Status;
  expiresAt: Date;
  email: string;
  role: string;
  inviterId: string;
};

const row = (
  id: string,
  status: Status = 'pending',
  { expiresInMs = HOUR, organizationId = ORG } = {}
): Row => ({
  id,
  organizationId,
  status,
  expiresAt: new Date(NOW.getTime() + expiresInMs),
  email: `${id}@test.local`,
  role: 'member',
  inviterId: 'inviter',
});

const ROWS: Row[] = [
  row('p1'),
  row('p2'),
  row('p3'),
  row('canceled', 'canceled'),
  row('accepted', 'accepted'),
  row('rejected', 'rejected'),
  row('expired', 'pending', { expiresInMs: -HOUR }),
  row('expires-now', 'pending', { expiresInMs: 0 }),
  row('foreign', 'pending', { organizationId: FOREIGN }),
];

const live = (row: Row) => row.status === 'pending' && row.expiresAt > NOW;

class InvitationRows {
  readonly rows: Row[];

  constructor(rows: Row[]) {
    this.rows = rows.map((row) => ({ ...row }));
  }

  cancel(match: (row: Row) => boolean) {
    for (const row of this.rows) if (match(row)) row.status = 'canceled';
  }
}

class FakeInvitations extends InvitationsRepository {
  readonly calls = { findPending: 0, findPendingIds: 0 };
  readonly findPendingIdsArgs: [string, string[]][] = [];
  lookupError: unknown = null;

  constructor(private readonly table: InvitationRows) {
    super();
  }

  listPending = vi.fn<InvitationsRepository['listPending']>();

  findPending(invitationId: string) {
    this.calls.findPending++;
    if (this.lookupError) return Promise.reject(this.lookupError);
    const found = this.table.rows.find(
      (row) => row.id === invitationId && live(row)
    );
    return Promise.resolve(
      found
        ? {
            email: found.email,
            organizationName: 'Acme',
            organizationId: found.organizationId,
          }
        : null
    );
  }

  findPendingIds(organizationId: string, invitationIds: string[]) {
    this.calls.findPendingIds++;
    this.findPendingIdsArgs.push([organizationId, [...invitationIds]]);
    if (this.lookupError) return Promise.reject(this.lookupError);
    const unorderedIds = this.table.rows
      .filter(
        (row) =>
          row.organizationId === organizationId &&
          invitationIds.includes(row.id) &&
          live(row)
      )
      .map((row) => row.id)
      .reverse();
    return Promise.resolve(unorderedIds);
  }
}

class FakeOrganizations extends OrganizationsGateway {
  readonly calls = { cancelInvitation: 0, cancelInvitations: 0 };
  readonly cancelInvitationsArgs: [string, string[]][] = [];
  writeError: unknown = null;

  constructor(private readonly table: InvitationRows) {
    super();
  }

  list = vi.fn<OrganizationsGateway['list']>();
  create = vi.fn<OrganizationsGateway['create']>();
  update = vi.fn<OrganizationsGateway['update']>();
  listInvitations = vi.fn<OrganizationsGateway['listInvitations']>();
  acceptInvitation = vi.fn<OrganizationsGateway['acceptInvitation']>();
  invite = vi.fn<OrganizationsGateway['invite']>();
  updateMemberRole = vi.fn<OrganizationsGateway['updateMemberRole']>();
  removeMember = vi.fn<OrganizationsGateway['removeMember']>();
  addMember = vi.fn<OrganizationsGateway['addMember']>();
  setActive = vi.fn<OrganizationsGateway['setActive']>();

  cancelInvitation(_headers: Headers, invitationId: string) {
    this.calls.cancelInvitation++;
    if (this.writeError) return Promise.reject(this.writeError);
    if (!this.table.rows.some((row) => row.id === invitationId)) {
      return Promise.reject(organizationError('INVITATION_NOT_FOUND'));
    }
    this.table.cancel((row) => row.id === invitationId);
    return Promise.resolve();
  }

  cancelInvitations(organizationId: string, invitationIds: string[]) {
    this.calls.cancelInvitations++;
    this.cancelInvitationsArgs.push([organizationId, [...invitationIds]]);
    if (this.writeError) return Promise.reject(this.writeError);
    this.table.cancel(
      (row) =>
        row.organizationId === organizationId && invitationIds.includes(row.id)
    );
    return Promise.resolve();
  }
}

function setup(rows: Row[] = ROWS) {
  const table = new InvitationRows(rows);
  const invitations = new FakeInvitations(table);
  const organizations = new FakeOrganizations(table);
  const unconnectedDb = new PrismaService();
  const service = new OrganizationsService(
    organizations,
    new PrismaWorkspaceMembersRepository(unconnectedDb),
    invitations,
    new PrismaJoinAccessRepository(unconnectedDb),
    fakeStorage
  );
  return { table, invitations, organizations, service };
}

function perIdRevokeReference(
  service: OrganizationsService,
  viewer: WorkspaceViewer,
  ids: string[]
): Promise<BulkResult> {
  if (!canWorkspace('revokeInvitation', viewer.workspaceRole)) {
    return Promise.reject(organizationError('FORBIDDEN'));
  }
  return runBulk(ids, async (id) => {
    await service.revokeInvitation(new Headers(), viewer, id);
    return null;
  });
}

const viewer = (workspaceRole: WorkspaceRole): WorkspaceViewer => ({
  userId: `user-${workspaceRole}`,
  organizationId: ORG,
  workspaceRole,
});

const ID_SETS: Record<string, string[]> = {
  empty: [],
  'all pending': ['p1', 'p2', 'p3'],
  'every status': [
    'canceled',
    'accepted',
    'rejected',
    'expired',
    'expires-now',
    'foreign',
    'missing',
  ],
  duplicates: ['p1', 'p1', 'canceled', 'p2', 'canceled', 'p1'],
  'mixed order': [
    'p3',
    'missing',
    'expired',
    'p1',
    'foreign',
    'accepted',
    'p2',
    'expires-now',
  ],
};

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterAll(() => vi.useRealTimers());

describe('OrganizationsService.revokeInvitations', () => {
  const cases = (['owner', 'admin'] as const).flatMap((role) =>
    Object.entries(ID_SETS).map(([name, ids]) => ({
      name: `${role}: ${name}`,
      role,
      ids,
    }))
  );

  it.each(cases)(
    'matches the per-id reference: $name',
    async ({ role, ids }) => {
      const before = setup();
      const after = setup();

      const expected = await perIdRevokeReference(
        before.service,
        viewer(role),
        ids
      );
      const actual = await after.service.revokeInvitations(
        new Headers(),
        viewer(role),
        ids
      );

      expect(actual).toEqual(expected);
      expect(after.table.rows).toEqual(before.table.rows);
    }
  );

  it('matches the reference when the same ids are revoked again', async () => {
    const before = setup();
    const after = setup();
    const ids = ['p2', 'missing', 'p1'];

    for (let round = 0; round < 2; round++) {
      const expected = await perIdRevokeReference(
        before.service,
        viewer('admin'),
        ids
      );
      expect(
        await after.service.revokeInvitations(
          new Headers(),
          viewer('admin'),
          ids
        )
      ).toEqual(expected);
    }
    expect(after.table.rows).toEqual(before.table.rows);
    expect(after.organizations.calls.cancelInvitations).toBe(1);
  });

  it('keeps first-seen order across done and skipped ids', async () => {
    const { service } = setup();
    expect(
      await service.revokeInvitations(new Headers(), viewer('admin'), [
        'p3',
        'canceled',
        'p1',
        'missing',
        'p3',
        'p2',
      ])
    ).toEqual({
      done: ['p3', 'p1', 'p2'],
      skipped: [
        { id: 'canceled', reason: 'not_found' },
        { id: 'missing', reason: 'not_found' },
      ],
    });
  });

  it('changes only the status of the revoked rows', async () => {
    const { table, service } = setup();

    await service.revokeInvitations(new Headers(), viewer('admin'), [
      'p1',
      'foreign',
      'expired',
    ]);

    expect(table.rows).toEqual(
      ROWS.map((row) =>
        row.id === 'p1' ? { ...row, status: 'canceled' } : row
      )
    );
  });

  it.each([[[]], [['p1']]])(
    'refuses a plain member before any lookup (%j)',
    async (ids) => {
      const before = setup();
      const after = setup();

      await expect(
        perIdRevokeReference(before.service, viewer('member'), ids)
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(
        after.service.revokeInvitations(new Headers(), viewer('member'), ids)
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(after.invitations.calls).toEqual({
        findPending: 0,
        findPendingIds: 0,
      });
      expect(after.organizations.calls).toEqual({
        cancelInvitation: 0,
        cancelInvitations: 0,
      });
    }
  );

  it('touches nothing for an empty list', async () => {
    const { invitations, organizations, service } = setup();

    expect(
      await service.revokeInvitations(new Headers(), viewer('admin'), [])
    ).toEqual({ done: [], skipped: [] });
    expect(invitations.calls.findPendingIds).toBe(0);
    expect(organizations.calls.cancelInvitations).toBe(0);
  });

  it('reads once and does not write when every id is skipped', async () => {
    const { invitations, organizations, service } = setup();

    const result = await service.revokeInvitations(
      new Headers(),
      viewer('admin'),
      ID_SETS['every status']!
    );

    expect(result.done).toEqual([]);
    expect(invitations.calls.findPendingIds).toBe(1);
    expect(organizations.calls.cancelInvitations).toBe(0);
  });

  it.each([
    'INVITATION_NOT_FOUND',
    'NOT_FOUND',
    'FORBIDDEN',
    'LAST_OWNER',
  ] as const)('maps a %s lookup error like the reference', async (code) => {
    const before = setup();
    const after = setup();
    before.invitations.lookupError = organizationError(code);
    after.invitations.lookupError = organizationError(code);
    const ids = ['p1', 'missing', 'p1', 'p2'];

    const expected = await perIdRevokeReference(
      before.service,
      viewer('admin'),
      ids
    );
    expect(
      await after.service.revokeInvitations(new Headers(), viewer('admin'), ids)
    ).toEqual(expected);
    expect(expected.skipped).toHaveLength(3);
    expect(after.organizations.calls.cancelInvitations).toBe(0);
  });

  it.each(['INVITATION_NOT_FOUND', 'FORBIDDEN'] as const)(
    'maps a %s write error like the reference',
    async (code) => {
      const before = setup();
      const after = setup();
      before.organizations.writeError = organizationError(code);
      after.organizations.writeError = organizationError(code);
      const ids = ['p2', 'missing', 'p1', 'canceled', 'p2'];

      const expected = await perIdRevokeReference(
        before.service,
        viewer('admin'),
        ids
      );
      expect(
        await after.service.revokeInvitations(
          new Headers(),
          viewer('admin'),
          ids
        )
      ).toEqual(expected);
      expect(expected.done).toEqual([]);
      expect(after.table.rows).toEqual(before.table.rows);
    }
  );

  it.each(['lookup', 'write'] as const)(
    'rejects the whole request on an unexpected %s failure, like the reference',
    async (stage) => {
      const failure = new Error('connection lost');
      const before = setup();
      const after = setup();
      for (const { invitations, organizations } of [before, after]) {
        if (stage === 'lookup') invitations.lookupError = failure;
        else organizations.writeError = failure;
      }

      await expect(
        perIdRevokeReference(before.service, viewer('admin'), ['p1', 'p2'])
      ).rejects.toBe(failure);
      await expect(
        after.service.revokeInvitations(new Headers(), viewer('admin'), [
          'p1',
          'p2',
        ])
      ).rejects.toBe(failure);
      expect(after.table.rows).toEqual(ROWS);
    }
  );

  describe.each([1, 20, 50, 100])('with %i pending invitations', (size) => {
    const rows = Array.from({ length: size }, (_, index) =>
      row(`bulk-${index}`)
    );
    const ids = rows.map((row) => row.id);

    it('reads once and writes once', async () => {
      const { table, invitations, organizations, service } = setup(rows);

      const result = await service.revokeInvitations(
        new Headers(),
        viewer('admin'),
        ids
      );

      expect(result).toEqual({ done: ids, skipped: [] });
      expect(invitations.calls).toEqual({ findPending: 0, findPendingIds: 1 });
      expect(organizations.calls).toEqual({
        cancelInvitation: 0,
        cancelInvitations: 1,
      });
      expect(invitations.findPendingIdsArgs).toEqual([[ORG, ids]]);
      expect(organizations.cancelInvitationsArgs).toEqual([[ORG, ids]]);
      expect(table.rows.every((row) => row.status === 'canceled')).toBe(true);
    });
  });
});

describe('PrismaInvitationsRepository.findPendingIds', () => {
  it('reads pending, unexpired ids of the workspace in one query', async () => {
    const db = new PrismaService();
    const findMany = vi
      .spyOn(db.invitation, 'findMany')
      .mockResolvedValue([{ ...row('b'), createdAt: NOW }]);
    const repository = new PrismaInvitationsRepository(db);

    expect(await repository.findPendingIds(ORG, ['a', 'b'])).toEqual(['b']);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        organizationId: ORG,
        id: { in: ['a', 'b'] },
        status: 'pending',
        expiresAt: { gt: NOW },
      },
      select: { id: true },
    });
  });
});
