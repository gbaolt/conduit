import type { LiveStream, Room } from '@conduit/contract';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CanvasesService } from '@/canvases/application/canvases.service';
import { canvasError } from '@/canvases/domain/canvas-errors';
import type {
  LiveQueries,
  LiveQuery,
} from '@/realtime/domain/live-queries.port';
import { NeonLiveQueries } from '@/realtime/infrastructure/neon-live-queries';
import type { RoomsRepository } from '@/rooms/domain/rooms.repository';

import { RealtimeService, type RealtimeViewer } from './realtime.service';

const viewer: RealtimeViewer = {
  userId: 'u1',
  organizationId: 'org',
  workspaceRole: 'member',
};
const since = new Date('2026-11-07T00:00:00.000Z');
const stream = { kind: 'conversation', roomId: 'c1', since } as const;

const canvasStreams = [
  { kind: 'canvasYjs', canvasId: 'canvas', after: '9007199254740993' },
  { kind: 'canvasAwareness', canvasId: 'canvas', since },
] as const satisfies readonly LiveStream[];
const canvasActivity = { kind: 'canvasActivity', canvasId: 'canvas' } as const;

afterEach(() => vi.unstubAllEnvs());

function setup(channel: Partial<Room> | null, neon?: NeonLiveQueries) {
  const sealed: LiveQuery[] = [];
  const liveQueries: LiveQueries = {
    seal: async (query) => {
      sealed.push(query);
      if (neon) return neon.seal(query);
      return {
        capability: 'cap',
        queryFingerprint: 'fp',
        expiresAt: 1,
        url: 'wss://live',
      };
    },
  };
  const channels = {
    find: async () =>
      channel && {
        visibility: 'public',
        isDefault: false,
        archivedAt: null,
        membership: null,
        ...channel,
      },
  } as Partial<RoomsRepository> as RoomsRepository;
  const loadCanvas = vi.fn<CanvasesService['load']>();
  const service = new RealtimeService(liveQueries, channels, {
    load: loadCanvas,
  });
  return { service, sealed, loadCanvas };
}

describe('RealtimeService.seal', () => {
  it.each(canvasStreams)(
    'seals $kind with canvas read access',
    async (stream) => {
      const { service, sealed, loadCanvas } = setup(null);

      await expect(service.seal(viewer, stream)).resolves.toMatchObject({
        capability: 'cap',
      });
      expect(loadCanvas).toHaveBeenCalledWith(viewer, stream.canvasId, 'view');
      expect(sealed).toHaveLength(1);
      if (stream.kind === 'canvasYjs') {
        expect(sealed[0]?.sql).toContain('AND id > $2::bigint');
        expect(sealed[0]?.parameters).toEqual(['canvas', stream.after]);
      } else {
        expect(sealed[0]?.sql).toContain('FROM "CanvasAwareness"');
        expect(sealed[0]?.parameters).toEqual(['canvas', since, 'u1']);
      }
    }
  );

  it('seals canvasActivity with canvas read access', async () => {
    const { service, sealed, loadCanvas } = setup(null);

    await expect(service.seal(viewer, canvasActivity)).resolves.toMatchObject({
      capability: 'cap',
    });
    expect(loadCanvas).toHaveBeenCalledWith(viewer, 'canvas', 'view');
    expect(sealed).toEqual([
      {
        sql: 'SELECT "commentsRevision", "versionsRevision" FROM "Canvas" WHERE "id" = $1',
        parameters: ['canvas'],
      },
    ]);
  });

  it.each([...canvasStreams, canvasActivity])(
    'refuses $kind without canvas read access',
    async (stream) => {
      const { service, sealed, loadCanvas } = setup(null);
      loadCanvas.mockRejectedValueOnce(canvasError('NOT_FOUND'));

      await expect(service.seal(viewer, stream)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      expect(sealed).toEqual([]);
    }
  );

  it('keeps one canvas update fingerprint across two renewals', async () => {
    vi.stubEnv('NEON_REALTIME_URL', 'wss://live.example/ws');
    vi.stubEnv(
      'NEON_REALTIME_SECRET',
      `nrt_live_1${Buffer.alloc(32, 7).toString('base64url')}`
    );
    vi.stubEnv('DATABASE_URL', 'postgres://unused@localhost/unused');
    const { service } = setup(null, new NeonLiveQueries());
    const stream = canvasStreams[0];

    const initial = await service.seal(viewer, stream);
    const first = await service.seal(viewer, stream);
    const second = await service.seal(viewer, stream);
    expect(first.queryFingerprint).toBe(initial.queryFingerprint);
    expect(second.queryFingerprint).toBe(initial.queryFingerprint);
    expect(
      new Set([initial.capability, first.capability, second.capability]).size
    ).toBe(3);
  });

  it('seals the conversation query for a channel the viewer can read', async () => {
    const { service, sealed } = setup({});

    await expect(service.seal(viewer, stream)).resolves.toMatchObject({
      capability: 'cap',
    });
    expect(sealed).toHaveLength(1);
    expect(sealed[0]?.parameters).toEqual(['c1', since]);
    expect(sealed[0]?.sql).toContain('FROM "Message" m');
    expect(sealed[0]?.sql).toContain('WHERE m."channelId" = $1');
  });

  it('seals the thread query for the root and its replies', async () => {
    const { service, sealed } = setup({});

    await service.seal(viewer, {
      kind: 'thread',
      roomId: 'c1',
      parentId: 'm1',
      since,
    });

    expect(sealed[0]?.parameters).toEqual(['c1', 'm1', since]);
    expect(sealed[0]?.sql).toContain('m."parentId" = $2 OR m."id" = $2');
  });

  it('refuses a thread of a private channel the viewer is not in', async () => {
    const { service, sealed } = setup({ visibility: 'private' });

    await expect(
      service.seal(viewer, {
        kind: 'thread',
        roomId: 'c1',
        parentId: 'm1',
        since,
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(sealed).toEqual([]);
  });

  it('seals the sidebar and presence streams without a channel check', async () => {
    const { service, sealed } = setup(null);

    await service.seal(viewer, { kind: 'sidebar' });
    await service.seal(viewer, { kind: 'presence' });

    expect(sealed.map((query) => query.parameters)).toEqual([
      ['u1', 'org'],
      ['org'],
    ]);
  });

  it('seals the typing stream for the viewer, leaving their own rows out', async () => {
    const { service, sealed } = setup({});

    await service.seal(viewer, { kind: 'typing', roomId: 'c1', since });

    expect(sealed[0]?.parameters).toEqual(['c1', since, 'u1']);
    expect(sealed[0]?.sql).toContain('"userId" <> $3');
  });

  it('refuses the typing stream of a channel the viewer cannot read', async () => {
    const { service, sealed } = setup({ visibility: 'private' });

    await expect(
      service.seal(viewer, { kind: 'typing', roomId: 'c1', since })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(sealed).toEqual([]);
  });

  it('refuses a private channel the viewer is not in', async () => {
    const { service, sealed } = setup({ visibility: 'private' });

    await expect(service.seal(viewer, stream)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(sealed).toEqual([]);
  });

  it('refuses a channel that does not exist', async () => {
    const { service } = setup(null);

    await expect(service.seal(viewer, stream)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
