import {
  PROFILE_FILES_MAX,
  PROFILE_ISSUES_MAX,
  ProfileSchema,
} from '@conduit/contract';
import type { Prisma } from '@generated/prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FilesService } from '@/files/application/files.service';
import { PrismaFilesRepository } from '@/files/infrastructure/prisma-files.repository';
import { prisma } from '@/infrastructure/database/prisma.service';
import { PrismaAssignedIssuesRepository } from '@/issues/infrastructure/prisma-assigned-issues.repository';
import { organizationError } from '@/organizations/domain/organization-errors';
import { PrismaRoomsRepository } from '@/rooms/infrastructure/prisma-rooms.repository';
import {
  createWorkspace,
  type Workspace,
} from '@/shared/testing/workspace-fixture';
import { createFakeStorage } from '@/storage/testing/fake-object-storage';
import { PrismaWorkspaceMembersRepository } from '@/workspaces/infrastructure/prisma-workspace-members.repository';

import { ProfilesService } from './profiles.service';

describe.skipIf(!process.env.TEST_DATABASE_URL)('ProfilesService', () => {
  const rooms = new PrismaRoomsRepository(prisma);
  const members = new PrismaWorkspaceMembersRepository(prisma);
  const service = new ProfilesService(
    members,
    rooms,
    new PrismaAssignedIssuesRepository(prisma),
    new FilesService(
      new PrismaFilesRepository(prisma),
      rooms,
      createFakeStorage().storage
    )
  );
  let workspace: Workspace;
  let foreign: Workspace;
  let shared: string;
  let viewerOnly: string;
  let privateRoom: string;
  let publicRoom: string;
  let archived: string;
  let visibleFiles: string[];
  let privateFile: string;
  let otherDmFile: string;
  let privateIssue: string;
  let publicIssue: string;
  let archivedIssue: string;
  let undatedIssue: string;
  let laterIssue: string;
  let tiedIssue: string;
  let ownIssue: string;
  const viewer = () => ({
    userId: workspace.people.owner.userId,
    organizationId: workspace.organizationId,
    workspaceRole: 'owner' as const,
  });
  const target = () => workspace.people.member.userId;
  const getTarget = () => service.get(viewer(), target());

  async function channel(
    name: string,
    people: string[],
    fields: Pick<Prisma.RoomCreateManyInput, 'visibility' | 'archivedAt'> = {}
  ) {
    const row = await prisma.room.create({
      data: {
        organizationId: workspace.organizationId,
        name,
        issuePrefix: name.replaceAll('-', '').toUpperCase(),
        members: { create: people.map((userId) => ({ userId })) },
        ...fields,
      },
      select: { id: true },
    });
    return row.id;
  }

  async function dm(people: string[]) {
    const { id } = await prisma.room.create({
      data: {
        organizationId: workspace.organizationId,
        name: crypto.randomUUID(),
        kind: 'DM',
        visibility: 'PRIVATE',
        members: { create: people.map((userId) => ({ userId })) },
      },
      select: { id: true },
    });
    return id;
  }

  type IssueSeed = Pick<Prisma.IssueCreateManyInput, 'number'> &
    Partial<
      Pick<Prisma.IssueCreateManyInput, 'dueDate' | 'status' | 'deletedAt'>
    >;

  async function seedIssues(
    roomId: string,
    assigneeId: string,
    seeds: IssueSeed[]
  ) {
    const rows = await prisma.issue.createManyAndReturn({
      data: seeds.map((seed) => ({
        organizationId: workspace.organizationId,
        roomId,
        creatorId: assigneeId,
        requestKey: crypto.randomUUID(),
        requestHash: 'fixture',
        title: `Issue ${seed.number}`,
        rank: seed.number,
        assigneeId,
        ...seed,
      })),
      select: { id: true, number: true },
    });
    await prisma.message.createMany({
      data: rows.map(({ id }) => ({
        roomId,
        authorId: assigneeId,
        clientId: crypto.randomUUID(),
        issueId: id,
        body: '',
      })),
    });
    return rows.sort((a, b) => a.number - b.number).map(({ id }) => id);
  }

  async function seedFiles(roomId: string, types: string[], start: number) {
    const { id: messageId } = await prisma.message.create({
      data: {
        roomId,
        authorId: target(),
        clientId: crypto.randomUUID(),
        body: '',
      },
    });
    const rows = types.map((contentType, index) => {
      const id = crypto.randomUUID();
      return {
        id,
        organizationId: workspace.organizationId,
        roomId,
        messageId,
        uploaderId: target(),
        name: 'fixture',
        key: `files/${workspace.organizationId}/${id}/fixture`,
        contentType,
        size: 1,
        status: 'READY' as const,
        createdAt: new Date(start + index),
      };
    });
    await prisma.file.createMany({ data: rows });
    return rows.map(({ id }) => id).reverse();
  }

  beforeAll(async () => {
    workspace = await createWorkspace();
    foreign = await createWorkspace();
    const { userId } = viewer();
    [shared, viewerOnly, privateRoom, publicRoom, archived] = await Promise.all(
      [
        channel('z-shared', [userId, target(), foreign.people.owner.userId]),
        channel('viewer-only', [userId], { visibility: 'PRIVATE' }),
        channel('private', [target()], { visibility: 'PRIVATE' }),
        channel('public', [target()]),
        channel('archived', [userId, target()], { archivedAt: new Date() }),
      ]
    );
    const [viewerDm, otherDm] = await Promise.all([
      dm([userId, target()]),
      dm([target(), workspace.people.other.userId]),
    ]);
    const filesStart = Date.UTC(2030, 0, 1);
    const [
      sharedIssues,
      privateIssues,
      publicIssues,
      archivedIssues,
      ownIssues,
      sharedFiles,
      privateFiles,
      viewerDmFiles,
      otherDmFiles,
    ] = await Promise.all([
      seedIssues(shared, target(), [
        { number: 1 },
        { number: 2, dueDate: new Date('2030-02-02') },
        { number: 3, dueDate: new Date('2030-02-01') },
        { number: 4, status: 'DONE' },
        { number: 5, status: 'CANCELED' },
        { number: 6, deletedAt: new Date() },
      ]),
      seedIssues(privateRoom, target(), [{ number: 1 }]),
      seedIssues(publicRoom, target(), [
        { number: 1, dueDate: new Date('2030-02-01') },
      ]),
      seedIssues(archived, target(), [{ number: 7 }]),
      seedIssues(viewerOnly, userId, [{ number: 1 }]),
      seedFiles(
        shared,
        ['image/png', 'application/pdf', 'text/plain', 'video/mp4'],
        filesStart
      ),
      seedFiles(privateRoom, ['text/plain'], filesStart + 1000),
      seedFiles(viewerDm, ['text/plain'], filesStart + 500),
      seedFiles(otherDm, ['text/plain'], filesStart + 2000),
    ]);
    undatedIssue = sharedIssues[0]!;
    laterIssue = sharedIssues[1]!;
    tiedIssue = sharedIssues[2]!;
    privateIssue = privateIssues[0]!;
    publicIssue = publicIssues[0]!;
    archivedIssue = archivedIssues[0]!;
    ownIssue = ownIssues[0]!;
    visibleFiles = [...viewerDmFiles, ...sharedFiles];
    privateFile = privateFiles[0]!;
    otherDmFile = otherDmFiles[0]!;
  }, 60_000);

  afterAll(async () => {
    try {
      await workspace?.cleanup();
    } finally {
      await foreign?.cleanup();
    }
  });

  it('returns the shared active channels by name with the channel list member count', async () => {
    const [profile, listed] = await Promise.all([
      getTarget(),
      rooms.list(viewer(), false),
    ]);
    const defaultChannel = listed.find((room) => room.isDefault)!;
    const sharedChannel = listed.find((room) => room.id === shared)!;
    expect(sharedChannel.memberCount).toBe(2);
    expect(profile.channels).toEqual([
      {
        id: defaultChannel.id,
        name: defaultChannel.name,
        visibility: 'public',
        memberCount: 4,
      },
      {
        id: shared,
        name: 'z-shared',
        visibility: 'public',
        memberCount: sharedChannel.memberCount,
      },
    ]);
    expect(ProfileSchema.parse(profile)).toEqual(profile);
  });

  it('keeps a target-only private channel, its issues, and its files out of the profile and totals', async () => {
    const profile = await getTarget();
    expect(profile.channels.map(({ id }) => id)).not.toContain(privateRoom);
    expect(profile.issues.items.map(({ id }) => id)).not.toContain(
      privateIssue
    );
    expect(profile.issues.total).toBe(5);
    expect(profile.files.items.map(({ id }) => id)).not.toContain(privateFile);
  });

  it("lists files from the viewer's DM with the target and never from the target's other DMs", async () => {
    const { files } = await getTarget();
    expect(files.items.map(({ id }) => id)).not.toContain(otherDmFile);
    expect(files.items.map(({ id }) => id)).toEqual(
      visibleFiles.slice(0, PROFILE_FILES_MAX)
    );
    expect(files.total).toBe(visibleFiles.length);
  });

  it('includes open issues from readable public and archived channels in due-date and rank order', async () => {
    const profile = await getTarget();
    expect(profile.channels.map(({ id }) => id)).not.toContain(publicRoom);
    expect(profile.channels.map(({ id }) => id)).not.toContain(archived);
    expect(
      profile.issues.items.map(({ id, dueDate }) => [id, dueDate])
    ).toEqual([
      [publicIssue, '2030-02-01'],
      [tiedIssue, '2030-02-01'],
      [laterIssue, '2030-02-02'],
      [undatedIssue, null],
      [archivedIssue, null],
    ]);
  });

  it('counts all open issues beyond the cap', async () => {
    const userId = workspace.people.other.userId;
    const ids = await seedIssues(
      shared,
      userId,
      Array.from({ length: PROFILE_ISSUES_MAX + 2 }, (_, index) => ({
        number: 100 + index,
      }))
    );
    const { issues } = await service.get(viewer(), userId);
    expect(issues.items.map(({ id }) => id)).toEqual(
      ids.slice(0, PROFILE_ISSUES_MAX)
    );
    expect(issues.total).toBe(PROFILE_ISSUES_MAX + 2);
  });

  it('keeps visible issues and files for a deactivated target and hides their channels', async () => {
    const active = await getTarget();
    const { memberId } = workspace.people.member;
    await members.deactivate(memberId, viewer().userId);
    try {
      const profile = await getTarget();
      expect(profile).toEqual({ ...active, channels: [] });
    } finally {
      await members.reactivate(memberId);
    }
  });

  it('shows the viewer their own active channels and assigned issues', async () => {
    const scope = viewer();
    const [profile, listed] = await Promise.all([
      service.get(scope, scope.userId),
      rooms.list(scope, false),
    ]);
    const defaultChannel = listed.find((room) => room.isDefault)!;
    expect(profile.channels.map(({ id }) => id)).toEqual([
      defaultChannel.id,
      viewerOnly,
      shared,
    ]);
    expect(profile.issues.items.map(({ id }) => id)).toEqual([ownIssue]);
    expect(profile.files).toEqual({ items: [], total: 0 });
  });

  it('returns NOT_FOUND for someone from a different workspace', async () => {
    await expect(
      service.get(viewer(), foreign.people.owner.userId)
    ).rejects.toMatchObject(organizationError('NOT_FOUND'));
  });
});
