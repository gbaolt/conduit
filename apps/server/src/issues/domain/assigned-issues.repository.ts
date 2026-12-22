import type { Profile } from '@conduit/contract';

import type { IssueScope } from './issues.repository';

/** A read of one member's assigned issues for other features, which get no write access to issues with it. */
export abstract class AssignedIssuesRepository {
  /** Open channel issues assigned to the target and readable by the scope's user, soonest due first. */
  abstract open(
    scope: IssueScope,
    targetUserId: string
  ): Promise<Profile['issues']>;
}
