import { describe, expect, it } from 'vitest';

import type { PrismaService } from '@/infrastructure/database/prisma.service';
import { RoomTabsService } from '@/room-tabs/application/room-tabs.service';
import type { RoomsService } from '@/rooms/application/rooms.service';

import { PrismaRoomTabsRepository } from './prisma-room-tabs.repository';

describe('PrismaRoomTabsRepository Issues tab', () => {
  it.each([
    { kind: 'CHANNEL', issuePrefix: 'DES', expectedPrefix: 'DES' },
    { kind: 'CHANNEL', issuePrefix: null, expectedPrefix: null },
    { kind: 'DM', issuePrefix: 'DM', expectedPrefix: null },
  ])('exposes Issues only for an enabled channel (%j)', async (room) => {
    const db = {
      room: {
        findUniqueOrThrow: async () => ({
          ...room,
          tabLayout: { order: ['messages', 'issues'], hidden: ['issues'] },
        }),
      },
      roomFolder: { findMany: async () => [] },
      roomBookmark: { findMany: async () => [] },
      canvas: { findMany: async () => [] },
    } as unknown as PrismaService;
    const rooms = {
      find: async () => ({ id: 'room' }),
    } as unknown as RoomsService;
    const service = new RoomTabsService(
      new PrismaRoomTabsRepository(db),
      rooms
    );

    const state = await service.get(
      { userId: 'user', organizationId: 'org', workspaceRole: 'member' },
      'room'
    );

    expect(state.issuePrefix).toBe(room.expectedPrefix);
    expect(state.layout.order.includes('issues')).toBe(
      Boolean(room.expectedPrefix)
    );
    expect(state.layout.hidden).toEqual(room.expectedPrefix ? ['issues'] : []);
  });
});
