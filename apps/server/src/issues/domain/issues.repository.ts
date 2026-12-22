import type {
  CreateIssueInput,
  EnableIssuesInput,
  GetIssueInput,
  Issue,
  IssueEvent,
  IssueHistoryInput,
  ListIssuesInput,
  PolicyChannel,
  RoomTabLayout,
  UpdateIssueInput,
  WorkspaceRole,
} from '@conduit/contract';

export type IssueScope = {
  userId: string;
  organizationId: string;
  workspaceRole: WorkspaceRole;
};
export type IssueRoom = {
  id: string;
  prefix: string | null;
  policy: PolicyChannel;
  layout: RoomTabLayout;
};
export type IssueSource = { id: string; roomId: string; revision: string };
export type StoredIssue = {
  issue: Issue;
  requestHash: string;
  deletedAt: Date | null;
};
export type IssueChanges = Record<string, { before: unknown; after: unknown }>;

/** All operations in a session share one transaction, including access checks. */
export abstract class IssuesSession {
  abstract lockOrder(roomId: string): Promise<void>;
  abstract role(scope: IssueScope): Promise<WorkspaceRole | null>;
  abstract room(
    scope: IssueScope,
    roomId: string,
    lock?: boolean
  ): Promise<IssueRoom | null>;
  abstract find(
    scope: IssueScope,
    input: GetIssueInput
  ): Promise<StoredIssue | null>;
  /**
   * Locks the room's issue order before the root message and issue, then reads the room policy and the
   * caller's active workspace role. `workspaceRole` is null when the caller left or was deactivated.
   */
  abstract loadForWrite(
    scope: IssueScope,
    id: string
  ): Promise<{
    stored: StoredIssue;
    room: IssueRoom;
    workspaceRole: WorkspaceRole | null;
  } | null>;
  abstract findRequest(
    scope: IssueScope,
    requestKey: string
  ): Promise<StoredIssue | null>;
  abstract source(
    scope: IssueScope,
    id: string,
    lock?: boolean
  ): Promise<IssueSource | null>;
  abstract redactSources(scope: IssueScope, issues: Issue[]): Promise<Issue[]>;
  abstract assignable(
    scope: IssueScope,
    room: IssueRoom,
    userId: string
  ): Promise<boolean>;
  abstract enable(
    scope: IssueScope,
    input: EnableIssuesInput,
    room: IssueRoom
  ): Promise<{ roomId: string; prefix: string }>;
  abstract list(
    scope: IssueScope,
    input: ListIssuesInput
  ): Promise<{ issues: Issue[]; nextCursor: string | null }>;
  abstract history(
    input: IssueHistoryInput
  ): Promise<{ events: IssueEvent[]; nextCursor: number | null }>;
  abstract create(
    scope: IssueScope,
    input: CreateIssueInput,
    requestHash: string,
    changes: IssueChanges
  ): Promise<Issue>;
  abstract update(
    scope: IssueScope,
    input: UpdateIssueInput,
    changes: IssueChanges,
    issue: Issue
  ): Promise<Issue>;
  abstract delete(
    scope: IssueScope,
    issue: Issue,
    changes: IssueChanges
  ): Promise<void>;
}

export abstract class IssuesRepository {
  abstract transaction<T>(
    work: (session: IssuesSession) => Promise<T>
  ): Promise<T>;
}
