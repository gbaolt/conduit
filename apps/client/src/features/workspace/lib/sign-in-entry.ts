import type { Organization } from '@conduit/contract';

import type { LastVisit } from '@/lib/last-visit';

/** Where a session with no active workspace opens, as right after sign-in. */
export type SignInEntry =
  | { kind: 'open'; workspace: Organization }
  | { kind: 'choose' }
  | { kind: 'none' };

/**
 * One workspace opens. Several open the one last used in this browser, while the user still has it.
 * Otherwise the user chooses on onboarding.
 */
export function signInEntry(
  workspaces: Organization[],
  visit: LastVisit | null
): SignInEntry {
  const [only] = workspaces;
  if (workspaces.length === 1 && only) return { kind: 'open', workspace: only };

  const last = workspaces.find(({ id }) => id === visit?.workspaceId);
  if (last) return { kind: 'open', workspace: last };

  return workspaces.length > 1 ? { kind: 'choose' } : { kind: 'none' };
}
