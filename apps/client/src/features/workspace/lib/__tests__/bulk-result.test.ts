import { describe, expect, it } from 'vitest';

import { bulkResultMessage } from '../bulk-result';

describe('bulkResultMessage', () => {
  it('counts every item when none was skipped', () => {
    expect(
      bulkResultMessage({ done: ['a', 'b', 'c', 'd'], skipped: [] }, 'Changed')
    ).toBe('Changed 4');
  });

  it('names a single skip reason without a count', () => {
    expect(
      bulkResultMessage(
        { done: ['a', 'b'], skipped: [{ id: 'me', reason: 'self' }] },
        'Deactivated'
      )
    ).toBe('Deactivated 2, skipped 1 (self)');
  });

  it('groups mixed reasons, most common first', () => {
    expect(
      bulkResultMessage(
        {
          done: ['a'],
          skipped: [
            { id: 'b', reason: 'self' },
            { id: 'c', reason: 'owner' },
            { id: 'd', reason: 'owner' },
            { id: 'e', reason: 'not_found' },
          ],
        },
        'Changed'
      )
    ).toBe('Changed 1, skipped 4 (2 owner, 1 self, 1 not found)');
  });

  it('reports a batch where every item was skipped', () => {
    expect(
      bulkResultMessage(
        {
          done: [],
          skipped: [
            { id: 'a', reason: 'last_owner' },
            { id: 'b', reason: 'forbidden' },
          ],
        },
        'Changed'
      )
    ).toBe('Changed 0, skipped 2 (1 last owner, 1 not allowed)');
  });
});
