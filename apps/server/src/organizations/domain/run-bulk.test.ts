import { setImmediate } from 'node:timers/promises';

import { describe, expect, it } from 'vitest';

import { organizationError } from './organization-errors';
import { runBulk } from './run-bulk';

describe('runBulk', () => {
  it('applies each unique target once and keeps input order', async () => {
    const writes: string[] = [];
    const result = await runBulk(
      ['a', 'owner', 'b', 'a', 'missing'],
      async (id) => {
        if (id === 'owner') return 'owner';
        if (id === 'missing') throw organizationError('NOT_FOUND');
        if (id === 'a') await setImmediate();
        writes.push(id);
        return null;
      }
    );
    expect(writes.sort()).toEqual(['a', 'b']);
    expect(result).toEqual({
      done: ['a', 'b'],
      skipped: [
        { id: 'owner', reason: 'owner' },
        { id: 'missing', reason: 'not_found' },
      ],
    });
  });

  it('continues after expected per-target failures', async () => {
    expect(
      await runBulk(['denied', 'last', 'self', 'ok'], async (id) => {
        if (id === 'denied') throw organizationError('FORBIDDEN');
        if (id === 'last') throw organizationError('LAST_OWNER');
        return id === 'self' ? 'self' : null;
      })
    ).toEqual({
      done: ['ok'],
      skipped: [
        { id: 'denied', reason: 'forbidden' },
        { id: 'last', reason: 'last_owner' },
        { id: 'self', reason: 'self' },
      ],
    });
  });

  it('finishes started mutations before propagating an unexpected failure', async () => {
    const pendingWrites: Array<() => void> = [];
    const failure = new Error('upstream unavailable');
    let written = false;
    let settled = false;
    const outcome = runBulk(['slow', 'failure'], async (id) => {
      if (id === 'failure') throw failure;
      await new Promise<void>((resolve) => pendingWrites.push(resolve));
      written = true;
      return null;
    }).then(
      (result) => {
        settled = true;
        return result;
      },
      (error: unknown) => {
        settled = true;
        return error;
      }
    );
    await setImmediate();
    expect(settled).toBe(false);
    pendingWrites.forEach((resolve) => resolve());
    expect(await outcome).toBe(failure);
    expect(written).toBe(true);
  });
});
