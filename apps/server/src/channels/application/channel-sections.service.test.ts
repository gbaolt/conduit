import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ensureDefaultChannel } from '@/channels/infrastructure/default-channel';
import { PrismaChannelSectionsRepository } from '@/channels/infrastructure/prisma-channel-sections.repository';
import { prisma } from '@/infrastructure/database/prisma.service';
import {
  RoomsService,
  type RoomViewer,
} from '@/rooms/application/rooms.service';
import { PrismaRoomsRepository } from '@/rooms/infrastructure/prisma-rooms.repository';
import { PrismaWorkspaceMembersRepository } from '@/workspaces/infrastructure/prisma-workspace-members.repository';
import { PrismaWorkspaceSettingsRepository } from '@/workspaces/infrastructure/prisma-workspace-settings.repository';

import {
  ChannelSectionsService,
  type SectionViewer,
} from './channel-sections.service';
import { ChannelsService } from './channels.service';

// vi.hoisted runs before the imports above.
vi.hoisted(() => {
  // The prisma singleton reads DATABASE_URL on import; never let tests reach the shared database.
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ?? 'postgres://unused@localhost/unused';
});

const connectionString = process.env.TEST_DATABASE_URL;

describe.skipIf(!connectionString)('star and sections', () => {
  const sectionsRepository = new PrismaChannelSectionsRepository(prisma);
  const settings = new PrismaWorkspaceSettingsRepository(prisma);
  const rooms = new RoomsService(
    new PrismaRoomsRepository(prisma),
    new PrismaWorkspaceMembersRepository(prisma)
  );
  const channels = new ChannelsService(
    new PrismaRoomsRepository(prisma),
    sectionsRepository,
    new PrismaWorkspaceMembersRepository(prisma),
    settings,
    rooms
  );
  const sections = new ChannelSectionsService(sectionsRepository);
  const run = crypto.randomUUID();
  const organization = { id: run, name: 'Acme', slug: `acme-${run}` };
  const users = { owner: `${run}-owner`, member: `${run}-member` };
  const viewer = (
    userId: string,
    workspaceRole: RoomViewer['workspaceRole']
  ): RoomViewer & SectionViewer => ({
    userId,
    organizationId: organization.id,
    workspaceRole,
  });
  const owner = viewer(users.owner, 'owner');
  const member = viewer(users.member, 'member');
  let defaultChannelId: string;

  const membershipOf = async (v: RoomViewer, roomId: string) =>
    (await rooms.get(v.userId, roomId)).membership;

  beforeAll(async () => {
    await prisma.user.createMany({
      data: Object.values(users).map((id) => ({
        id,
        name: id,
        email: `${id}@test.local`,
      })),
    });
    await prisma.organization.create({
      data: { ...organization, createdAt: new Date() },
    });
    await prisma.member.createMany({
      data: [
        { userId: users.owner, role: 'owner' },
        { userId: users.member, role: 'member' },
      ].map((m) => ({
        ...m,
        organizationId: organization.id,
        createdAt: new Date(),
      })),
    });
    await ensureDefaultChannel(prisma, organization, [
      users.owner,
      users.member,
    ]);
    defaultChannelId = (
      await prisma.room.findUniqueOrThrow({
        where: { defaultForOrganizationId: organization.id },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: organization.id } });
    await prisma.user.deleteMany({
      where: { id: { in: Object.values(users) } },
    });
    await prisma.$disconnect();
  });

  it('stars and unstars only the caller’s own row, including the default channel', async () => {
    await rooms.star(member, defaultChannelId);
    expect((await membershipOf(member, defaultChannelId))?.starredAt).toEqual(
      expect.any(Date)
    );
    expect((await membershipOf(owner, defaultChannelId))?.starredAt).toBeNull();
    await rooms.unstar(member, defaultChannelId);
    expect(
      (await membershipOf(member, defaultChannelId))?.starredAt
    ).toBeNull();
  });

  it('refuses to star a channel the caller is not in', async () => {
    const channel = await channels.create(owner, {
      name: 'not-yours',
      visibility: 'public',
    });
    await expect(rooms.star(member, channel.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    const secret = await channels.create(owner, {
      name: 'secret',
      visibility: 'private',
    });
    await expect(rooms.star(member, secret.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('creates, lists, renames and orders only the caller’s own sections', async () => {
    const first = await sections.create(member, 'Projects');
    const second = await sections.create(member, 'Later');
    expect(second.position).toBe(first.position + 1);
    await expect(sections.create(member, 'Projects')).rejects.toMatchObject({
      code: 'NAME_TAKEN',
    });
    await expect(sections.create(owner, 'Projects')).resolves.toBeDefined();

    await expect(
      sections.rename(member, second.id, 'Soon')
    ).resolves.toMatchObject({ name: 'Soon' });
    await sections.reorder(member, [second.id, first.id]);
    expect((await sections.list(member)).map((s) => s.id)).toEqual([
      second.id,
      first.id,
    ]);
  });

  it('treats another user’s section as missing', async () => {
    const theirs = await sections.create(owner, 'Owner only');
    const channel = await channels.create(member, {
      name: 'mine',
      visibility: 'public',
    });

    expect(await sections.list(member)).not.toContainEqual(
      expect.objectContaining({ id: theirs.id })
    );
    await expect(
      sections.rename(member, theirs.id, 'Hijacked')
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(sections.delete(member, theirs.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(sections.reorder(member, [theirs.id])).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      channels.moveToSection(member, channel.id, theirs.id)
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await membershipOf(member, channel.id))?.sectionId).toBeNull();
  });

  it('creates a channel straight into the caller’s own section', async () => {
    const section = await sections.create(member, 'Fresh');
    const channel = await channels.create(member, {
      name: 'filed-at-birth',
      visibility: 'public',
      sectionId: section.id,
    });

    expect(channel.membership?.sectionId).toBe(section.id);
  });

  it('creates no channel in another user’s section', async () => {
    const theirs = await sections.create(owner, 'Not for members');

    await expect(
      channels.create(member, {
        name: 'never-born',
        visibility: 'public',
        sectionId: theirs.id,
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await channels.list(member)).not.toContainEqual(
      expect.objectContaining({ name: 'never-born' })
    );
  });

  it('treats an empty section id as missing', async () => {
    const channel = await channels.create(member, {
      name: 'unfiled',
      visibility: 'public',
    });

    await expect(
      channels.create(member, {
        name: 'empty-section',
        visibility: 'public',
        sectionId: '',
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      channels.moveToSection(member, channel.id, '')
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('keeps a deleted section’s channels and sends them back to Channels', async () => {
    const section = await sections.create(member, 'Doomed');
    const channel = await channels.create(member, {
      name: 'stays',
      visibility: 'public',
    });
    await channels.moveToSection(member, channel.id, section.id);
    expect((await membershipOf(member, channel.id))?.sectionId).toBe(
      section.id
    );

    await sections.delete(member, section.id);
    expect((await membershipOf(member, channel.id))?.sectionId).toBeNull();
  });
});
