import { describe, expect, it } from 'vitest';

import { parseLastVisit, restorePath } from '../last-visit';

const acme = { id: 'org_acme' };
const globex = { id: 'org_globex' };

describe('restorePath', () => {
  const rooms = { channels: [{ id: 'c1' }], dms: [{ id: 'd1' }] };

  it('restores the last page of the active workspace', () => {
    expect(
      restorePath(
        { workspaceId: acme.id, path: '/canvases/v1' },
        acme.id,
        rooms
      )
    ).toBe('/canvases/v1');
    expect(
      restorePath({ workspaceId: acme.id, path: '/dms/d1' }, acme.id, rooms)
    ).toBe('/dms/d1');
    expect(
      restorePath({ workspaceId: acme.id, path: '/search?q=x' }, acme.id, rooms)
    ).toBe('/search?q=x');
  });

  it('restores nothing from another workspace', () => {
    expect(
      restorePath(
        { workspaceId: globex.id, path: '/channels/c1' },
        acme.id,
        rooms
      )
    ).toBeNull();
  });

  it('opens the workspace home for a room that is gone', () => {
    expect(
      restorePath(
        { workspaceId: acme.id, path: '/channels/c9' },
        acme.id,
        rooms
      )
    ).toBeNull();
    expect(
      restorePath({ workspaceId: acme.id, path: '/dm/d9' }, acme.id, rooms)
    ).toBeNull();
  });

  it('trusts a room path when its list failed to load', () => {
    expect(
      restorePath({ workspaceId: acme.id, path: '/channels/c9' }, acme.id, {
        channels: null,
        dms: null,
      })
    ).toBe('/channels/c9');
  });

  it('does not restore home itself', () => {
    expect(
      restorePath({ workspaceId: acme.id, path: '/' }, acme.id, rooms)
    ).toBeNull();
  });
});

describe('parseLastVisit', () => {
  it('reads a stored visit', () => {
    expect(
      parseLastVisit('{"workspaceId":"org_acme","path":"/channels/c1"}')
    ).toEqual({ workspaceId: 'org_acme', path: '/channels/c1' });
  });

  it('drops malformed and unsafe entries', () => {
    expect(parseLastVisit(null)).toBeNull();
    expect(parseLastVisit('{oops')).toBeNull();
    expect(parseLastVisit('null')).toBeNull();
    expect(
      parseLastVisit('{"workspaceId":"org_acme","path":"//evil.com"}')
    ).toBeNull();
    expect(
      parseLastVisit('{"workspaceId":"org_acme","path":"https://evil.com"}')
    ).toBeNull();
  });
});
