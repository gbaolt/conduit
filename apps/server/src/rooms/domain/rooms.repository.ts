import type {
  ChannelPermissions,
  CreateChannelInput,
  NotifyLevel,
  ProfileChannel,
  Room,
  RoomMember,
} from '@conduit/contract';

/** Whose view of a channel to load: the member counts and the `membership` field depend on it. */
export type RoomScope = { userId: string; organizationId: string };

/** A member's own settings on a room. `undefined` leaves a field alone, and `null` clears it. */
export type MembershipPatch = {
  starredAt?: Date | null;
  sectionId?: string | null;
  notify?: NotifyLevel | null;
  mutedAt?: Date | null;
};

/** Channels and their members. Every channel it returns is the scope's view of it. */
export abstract class RoomsRepository {
  /** Public channels plus the private ones the scope's user belongs to. */
  abstract list(scope: RoomScope, archived: boolean): Promise<Room[]>;

  /** Active channels that both the scope's user and the target belong to, by name. */
  abstract sharedChannels(
    scope: RoomScope,
    targetUserId: string
  ): Promise<ProfileChannel[]>;

  /**
   * Every room the scope's user may read: the workspace's public channels, archived ones included, and every
   * channel or DM they are in. The one access check that files, search, and Ask Conduit share.
   */
  abstract accessibleRoomIds(scope: RoomScope): Promise<string[]>;

  /** Any channel in the scope's workspace, private or not. Callers check visibility. */
  abstract find(scope: RoomScope, roomId: string): Promise<Room | null>;

  /** Single-query channel read for access checks (omits memberCount and archivedByName). */
  abstract findForAccess(
    scope: RoomScope,
    roomId: string
  ): Promise<Room | null>;

  abstract findOrganizationId(roomId: string): Promise<string | null>;

  /**
   * Creates the channel with its creator as a manager, filed in their `sectionId` when given. Throws `NAME_TAKEN`.
   * Callers check that the section is the creator's own.
   */
  abstract create(scope: RoomScope, input: CreateChannelInput): Promise<Room>;

  /** Throws `NAME_TAKEN`. */
  abstract rename(
    scope: RoomScope,
    roomId: string,
    name: string
  ): Promise<Room>;

  /** `undefined` leaves a field alone. */
  abstract updateDetails(
    scope: RoomScope,
    roomId: string,
    details: { topic?: string | null; description?: string | null }
  ): Promise<Room>;

  /** Archives as the scope's user, or unarchives. */
  abstract setArchived(
    scope: RoomScope,
    roomId: string,
    archived: boolean
  ): Promise<Room>;

  /** Making a channel private also adds the scope's user, so they keep access. */
  abstract setVisibility(
    scope: RoomScope,
    roomId: string,
    visibility: Room['visibility']
  ): Promise<Room>;

  abstract setPermissions(
    scope: RoomScope,
    roomId: string,
    permissions: Partial<ChannelPermissions>
  ): Promise<Room>;

  abstract delete(roomId: string): Promise<void>;

  /**
   * Adds each user once. Users already in the channel are skipped.
   * With `addedBy`, each user added now also gets a `ROOM_ADD` Activity item, in the same transaction.
   */
  abstract addMembers(
    roomId: string,
    userIds: string[],
    addedBy?: { userId: string; organizationId: string }
  ): Promise<void>;

  /** Returns how many members were removed, 0 or 1. */
  abstract removeMember(roomId: string, userId: string): Promise<number>;

  /** The user's own settings on a room. Does nothing when they are not a member. */
  abstract updateMembership(
    roomId: string,
    userId: string,
    data: MembershipPatch
  ): Promise<void>;

  /** Current workspace members of the channel, managers first. */
  abstract listMembers(scope: RoomScope, roomId: string): Promise<RoomMember[]>;

  /** The member's channel role, or null when they are not a current workspace member in the channel. */
  abstract findMemberRole(
    scope: RoomScope,
    roomId: string,
    userId: string
  ): Promise<RoomMember['role'] | null>;

  /** Throws `LAST_MANAGER` when `demotingManager` would leave the channel with none. */
  abstract setMemberRole(
    scope: RoomScope,
    roomId: string,
    userId: string,
    role: RoomMember['role'],
    demotingManager: boolean
  ): Promise<void>;
}
