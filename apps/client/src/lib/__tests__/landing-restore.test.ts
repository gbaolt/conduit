import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function loadAt(path: string) {
  vi.resetModules();
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    { name: `http://localhost${path}` } as PerformanceEntry,
  ]);
  return import('../landing-restore');
}

describe('landing restore', () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('waits for the entry on a load of /', async () => {
    const restore = await loadAt('/');
    expect(restore.readLandingRestore()).toBe('pending');

    restore.resolveLandingRestore('/files');
    expect(restore.readLandingRestore()).toEqual({ path: '/files' });
  });

  it('keeps its first value', async () => {
    const restore = await loadAt('/');
    restore.resolveLandingRestore(null);
    restore.resolveLandingRestore('/files');
    expect(restore.readLandingRestore()).toBe('none');
  });

  it('restores nothing once the route has left /', async () => {
    const restore = await loadAt('/');
    restore.clearLandingRestore();
    restore.resolveLandingRestore('/files');
    expect(restore.readLandingRestore()).toBe('none');
  });

  it('restores nothing on a load of another page', async () => {
    const restore = await loadAt('/sign-in');
    expect(restore.readLandingRestore()).toBe('none');
  });
});
