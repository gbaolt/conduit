import { describe, expect, it } from 'vitest';

import {
  CreateIssueInputSchema,
  EnableIssuesInputSchema,
  GetIssueInputSchema,
  ListIssuesInputSchema,
  UpdateIssueInputSchema,
} from '../../schemas/issues';

describe('issue inputs', () => {
  it('normalizes reservations and display keys without admitting ambiguous keys', () => {
    expect(
      EnableIssuesInputSchema.parse({ roomId: 'r', prefix: ' eng ' })
    ).toEqual({ roomId: 'r', prefix: 'ENG' });
    expect(GetIssueInputSchema.parse({ key: 'eng-42' })).toEqual({
      key: 'ENG-42',
    });
    for (const key of ['ENG-0', 'ENG-01', 'ENG-2147483648', 'A-B-3']) {
      expect(GetIssueInputSchema.safeParse({ key }).success).toBe(false);
    }
    expect(
      GetIssueInputSchema.safeParse({ id: 'i', key: 'ENG-42' }).success
    ).toBe(false);
  });

  it('applies defaults once and never fills missing fields on a patch', () => {
    const input = {
      roomId: 'r',
      fields: { title: ' Ship ' },
      requestKey: 'req',
    };
    expect(CreateIssueInputSchema.parse(input).fields).toEqual({
      title: 'Ship',
      description: '',
      priority: 'NONE',
      status: 'BACKLOG',
      assigneeId: null,
      dueDate: null,
      labels: [],
    });
    const update = {
      id: 'i',
      expectedRevision: 1,
      patch: { assigneeId: null },
    };
    expect(UpdateIssueInputSchema.parse(update)).toEqual(update);
    for (const patch of [
      {},
      { creatorId: 'someone' },
      { dueDate: '2026-02-29' },
      { dueDate: '2026-02-28T00:00:00Z' },
      {
        labels: [
          { name: 'A', color: '#abcdef' },
          { name: ' a ', color: '#ffffff' },
        ],
      },
    ]) {
      expect(
        UpdateIssueInputSchema.safeParse({ ...update, patch }).success
      ).toBe(false);
    }
  });

  it('requires the scope to agree with the room and caps page size', () => {
    for (const invalid of [
      { scope: 'room' },
      { scope: 'created', roomId: 'r' },
      { scope: 'assigned', limit: 101 },
    ]) {
      expect(ListIssuesInputSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
