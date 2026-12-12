import { describe, expect, it } from 'vitest';

import {
  BulkIdsInputSchema,
  UpdateMemberRolesInputSchema,
} from '../organizations';

describe('bulk member inputs', () => {
  it.each([0, 101])('rejects %i ids before executing a batch', (count) => {
    const ids = Array.from({ length: count }, (_, index) => String(index));
    expect(BulkIdsInputSchema.safeParse({ ids }).success).toBe(false);
    expect(
      UpdateMemberRolesInputSchema.safeParse({ ids, role: 'admin' }).success
    ).toBe(false);
  });

  it.each([1, 100])('accepts %i ids', (count) => {
    const ids = Array.from({ length: count }, (_, index) => String(index));
    expect(BulkIdsInputSchema.parse({ ids })).toEqual({ ids });
  });

  it('allows member and admin roles and refuses owner', () => {
    for (const role of ['member', 'admin']) {
      expect(
        UpdateMemberRolesInputSchema.parse({ ids: ['a'], role }).role
      ).toBe(role);
    }
    expect(
      UpdateMemberRolesInputSchema.safeParse({ ids: ['a'], role: 'owner' })
        .success
    ).toBe(false);
  });
});
