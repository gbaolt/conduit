import type { Organization } from '@conduit/contract';
import { describe, expect, it } from 'vitest';

import { parseLastVisit, restorePath, signInEntry } from '../last-visit';

const acme = { id: 'org_acme', name: 'Acme' } as Organization;
const globex = { id: 'org_globex', name: 'Globex' } as Organization;

describe('signInEntry', () => {
  it('opens the only workspace, remembered or not', () => {
    expect(signInEntry([acme], null)).toEqual({
      kind: 'open',
      workspace: acme,
    });
    expect(signInEntry([acme], { workspaceId: 'org_gone', path: '/' })).toEqual(
      { kind: 'open', workspace: acme }
    );
  });

  it('sends a first sign-in with several workspaces to choose', () => {
    expect(signInEntry([acme, globex], null)).toEqual({ kind: 'choose' });
  });

  it('opens the workspace last used in this browser', () => {
    expect(
      signInEntry([acme, globex], {
        workspaceId: globex.id,
        path: '/channels/c1',
      })
    ).toEqual({ kind: 'open', workspace: globex });
  });

  it('asks again when the remembered workspace is no longer in the list', () => {
    expect(
      signInEntry([acme, globex], { workspaceId: 'org_left', path: '/' })
    ).toEqual({ kind: 'choose' });
  });

  it('opens nothing without workspaces', () => {
    expect(signInEntry([], null)).toEqual({ kind: 'none' });
  });
});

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
    expect(
      restorePath({ workspaceId: acme.id, path: '/channels/c1' }, null, rooms)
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

  it('trusts a room path while its list has not loaded', () => {
    expect(
      restorePath({ workspaceId: acme.id, path: '/channels/c9' }, acme.id, {})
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
