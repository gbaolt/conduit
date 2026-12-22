import { describe, expect, it } from 'vitest';

import { queryFor } from './live-streams';

const viewer = { userId: 'u1', organizationId: 'org' };
const since = new Date('2026-11-07T00:00:00.000Z');

describe('queryFor', () => {
  it.each([
    { kind: 'conversation', roomId: 'r1', since },
    { kind: 'thread', roomId: 'r1', parentId: 'm1', since },
  ] as const)(
    'projects roomId and the issue card reference for $kind messages',
    (stream) => {
      const { sql } = queryFor(stream, viewer);
      const selected = sql.slice('SELECT '.length, sql.indexOf(' FROM'));

      expect(selected).toContain('m."channelId" AS "roomId"');
      expect(selected.split(', ')).toContain('m."issueId"');
      expect(selected.split(', ')).toContain(
        'i."assigneeId" AS "issueAssigneeId"'
      );
      expect(selected.split(', ')).not.toContain('"roomId"');
      expect(sql).toContain('LEFT JOIN "Issue" i ON i."id" = m."issueId"');
    }
  );

  it('carries the viewer mute state on each sidebar row', () => {
    const { sql, parameters } = queryFor({ kind: 'sidebar' }, viewer);

    expect(sql).toContain('cm."mutedAt"');
    expect(parameters).toEqual(['u1', 'org']);
  });

  it('carries a DM’s latest message, and no message of a channel', () => {
    const { sql } = queryFor({ kind: 'sidebar' }, viewer);

    expect(sql).toContain('m."body" AS "lastBody"');
    expect(sql).toContain(`LEFT JOIN "Message" m ON c."kind" = 'DM'`);
    expect(sql).toContain('m."createdAt" = c."lastMessageAt"');
  });

  it('reads the viewer’s unread items in rooms they are still in, and nobody else’s', () => {
    const { sql, parameters } = queryFor({ kind: 'feed' }, viewer);

    expect(sql).toContain('"channelId" AS "roomId"');
    expect(sql).toContain('LEFT JOIN "ChannelMember" cm');
    expect(sql).toContain(
      `(a."readAt" IS NULL OR a."kind" = 'ISSUE_ASSIGNED')`
    );
    expect(parameters).toEqual(['u1', 'org']);
  });

  it('carries only the assigned issue’s revision, never its content', () => {
    const { sql } = queryFor({ kind: 'feed' }, viewer);
    const selected = sql.slice('SELECT '.length, sql.indexOf('\nFROM'));

    expect(selected).toContain('i."revision" AS "issueRevision"');
    expect(selected).not.toMatch(/title|description|body/);
  });

  it('streams only ids and times of issue hits, gated by active workspace membership and channel access', () => {
    const { sql, parameters } = queryFor(
      { kind: 'issueHits', issueIds: ['i1', 'i2'] },
      viewer
    );
    const selected = sql.slice('SELECT '.length, sql.indexOf('\nFROM'));

    expect(selected).toBe('i."id", i."updatedAt"::text AS "updatedAt"');
    expect(sql).toContain(
      'JOIN "Member" wm ON wm."organizationId" = $2 AND wm."userId" = $1'
    );
    expect(sql).toContain(
      'LEFT JOIN "MemberDeactivation" md ON md."memberId" = wm."id"'
    );
    expect(sql).toContain('md."memberId" IS NULL');
    expect(sql).toContain('cm."userId" = $1');
    expect(sql).toContain(`c."visibility" = 'PUBLIC'`);
    expect(sql).toContain('i."deletedAt" IS NULL');
    expect(parameters).toEqual(['u1', 'org', ['i1', 'i2']]);
  });
});
