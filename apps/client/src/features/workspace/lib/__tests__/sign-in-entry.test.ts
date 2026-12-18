import type { Organization } from '@conduit/contract';
import { describe, expect, it } from 'vitest';

import { signInEntry } from '../sign-in-entry';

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
