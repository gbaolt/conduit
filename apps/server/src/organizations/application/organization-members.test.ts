import {
  UpdateMemberRolesInputSchema,
  type WorkspaceRole,
} from '@conduit/contract';
import type { AuthService } from '@thallesp/nestjs-better-auth';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type Auth, auth } from '@/infrastructure/auth/auth.config';
import { prisma } from '@/infrastructure/database/prisma.service';
import { BetterAuthOrganizationsGateway } from '@/organizations/infrastructure/better-auth-organizations.gateway';
import { PrismaInvitationsRepository } from '@/organizations/infrastructure/prisma-invitations.repository';
import { PrismaJoinAccessRepository } from '@/organizations/infrastructure/prisma-join-access.repository';
import {
  createWorkspace,
  type Workspace,
} from '@/shared/testing/workspace-fixture';
import { fakeStorage } from '@/storage/testing/fake-object-storage';
import { PrismaWorkspaceMembersRepository } from '@/workspaces/infrastructure/prisma-workspace-members.repository';

import { OrganizationsService } from './organizations.service';

const connectionString = process.env.TEST_DATABASE_URL;

describe.skipIf(!connectionString)('OrganizationsService members', () => {
  const members = new PrismaWorkspaceMembersRepository(prisma);
  const service = new OrganizationsService(
    new BetterAuthOrganizationsGateway({ api: auth.api } as AuthService<Auth>),
    members,
    new PrismaInvitationsRepository(prisma),
    new PrismaJoinAccessRepository(prisma),
    fakeStorage
  );
  let workspace: Workspace;
  const people = () => workspace.people;
  const viewerOf = (
    name: keyof Workspace['people'],
    workspaceRole: WorkspaceRole
  ) => ({
    userId: people()[name].userId,
    organizationId: workspace.organizationId,
    workspaceRole,
  });

  beforeAll(async () => {
    workspace = await createWorkspace();
  });

  afterAll(() => workspace.cleanup());

  it('lets an admin promote a member to admin', async () => {
    await service.updateMemberRole(
      people().admin.headers,
      viewerOf('admin', 'admin'),
      people().member.memberId,
      'admin'
    );

    expect(
      await members.findRole(workspace.organizationId, people().member.userId)
    ).toBe('admin');
  });

  it('refuses an admin who changes an owner', async () => {
    await expect(
      service.updateMemberRole(
        people().admin.headers,
        viewerOf('admin', 'admin'),
        people().owner.memberId,
        'member'
      )
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('refuses to demote the last owner', async () => {
    await expect(
      service.updateMemberRole(
        people().owner.headers,
        viewerOf('owner', 'owner'),
        people().owner.memberId,
        'admin'
      )
    ).rejects.toMatchObject({ code: 'LAST_OWNER' });
  });

  it('refuses an admin who removes an owner', async () => {
    await expect(
      service.removeMember(
        people().admin.headers,
        viewerOf('admin', 'admin'),
        people().owner.memberId
      )
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('removes a member and their channel memberships', async () => {
    const channelRows = () =>
      prisma.roomMember.count({
        where: {
          userId: people().other.userId,
          room: { organizationId: workspace.organizationId },
        },
      });
    expect(await channelRows()).toBeGreaterThan(0);

    await service.removeMember(
      people().admin.headers,
      viewerOf('admin', 'admin'),
      people().other.memberId
    );

    expect(
      await members.findRole(workspace.organizationId, people().other.userId)
    ).toBe(null);
    expect(await channelRows()).toBe(0);
  });

  it('reports a member that is not in the workspace', async () => {
    await expect(
      service.removeMember(
        people().admin.headers,
        viewerOf('admin', 'admin'),
        people().other.memberId
      )
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('hides a workspace from a user deactivated in it', async () => {
    const memberId = people().member.memberId;
    const userId = people().member.userId;
    await members.deactivate(memberId, people().owner.userId);

    const listed = await service.list(people().member.headers, userId);

    expect(listed.map(({ id }) => id)).not.toContain(workspace.organizationId);
  });

  it('changes permitted targets once, skips owners and unknown ids, and retries', async () => {
    const memberId = people().member.memberId;
    const input = {
      ids: [people().owner.memberId, memberId, 'unknown', memberId],
      role: 'member' as const,
    };
    const expected = {
      done: [memberId],
      skipped: [
        { id: people().owner.memberId, reason: 'owner' },
        { id: 'unknown', reason: 'not_found' },
      ],
    };
    expect(
      await service.updateMemberRoles(
        people().admin.headers,
        viewerOf('admin', 'admin'),
        input
      )
    ).toEqual(expected);
    expect(
      await service.updateMemberRoles(
        people().admin.headers,
        viewerOf('admin', 'admin'),
        input
      )
    ).toEqual(expected);
    expect(
      await members.findMember(workspace.organizationId, memberId)
    ).toMatchObject({ role: 'member' });
  });

  it('reports last_owner and continues with another target', async () => {
    expect(
      await service.updateMemberRoles(
        people().owner.headers,
        viewerOf('owner', 'owner'),
        {
          ids: [people().owner.memberId, people().admin.memberId],
          role: 'admin',
        }
      )
    ).toEqual({
      done: [people().admin.memberId],
      skipped: [{ id: people().owner.memberId, reason: 'last_owner' }],
    });
    expect(
      await members.findRole(workspace.organizationId, people().owner.userId)
    ).toBe('owner');
  });

  it('rejects non-admins even when none of the ids exists', async () => {
    await expect(
      service.updateMemberRoles(
        people().member.headers,
        viewerOf('member', 'member'),
        {
          ids: ['unknown'],
          role: 'admin',
        }
      )
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('processes self-demotion last and preserves the last owner', async () => {
    const fresh = await createWorkspace();
    const actor = {
      userId: fresh.people.owner.userId,
      organizationId: fresh.organizationId,
      workspaceRole: 'owner' as const,
    };
    try {
      await service.updateMemberRole(
        fresh.people.owner.headers,
        actor,
        fresh.people.admin.memberId,
        'owner'
      );
      expect(
        await service.updateMemberRoles(fresh.people.owner.headers, actor, {
          ids: [
            fresh.people.owner.memberId,
            fresh.people.admin.memberId,
            fresh.people.member.memberId,
          ],
          role: 'member',
        })
      ).toEqual({
        done: [fresh.people.admin.memberId, fresh.people.member.memberId],
        skipped: [{ id: fresh.people.owner.memberId, reason: 'last_owner' }],
      });
      expect(
        await members.findRole(fresh.organizationId, fresh.people.owner.userId)
      ).toBe('owner');
      expect(
        await members.findRole(fresh.organizationId, fresh.people.admin.userId)
      ).toBe('member');
    } finally {
      await fresh.cleanup();
    }
  }, 30_000);
});

it('rejects a 101-id role input at the contract boundary', () => {
  expect(
    UpdateMemberRolesInputSchema.safeParse({
      ids: Array.from({ length: 101 }, (_, i) => String(i)),
      role: 'admin',
    }).success
  ).toBe(false);
});
