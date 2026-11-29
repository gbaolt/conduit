export type LiveblocksPermission =
  | 'room:read'
  | 'room:presence:write'
  | 'room:write';

/** What other people in the room see of this user: their name, avatar, and cursor color. */
export type LiveblocksUserInfo = {
  name: string;
  image: string | null;
  color: string;
};

/** The one Liveblocks room that holds a canvas's live document and cursors. */
export function liveblocksRoomId(organizationId: string, canvasId: string) {
  return `canvas:${organizationId}:${canvasId}`;
}

export abstract class LiveblocksPort {
  /** False when no `LIVEBLOCKS_SECRET_KEY` is set, so canvases fall back to single-user saves. */
  abstract readonly enabled: boolean;

  /** A token that opens `roomId` alone, with `permissions`. */
  abstract authorize(
    userId: string,
    userInfo: LiveblocksUserInfo,
    roomId: string,
    permissions: LiveblocksPermission[]
  ): Promise<string>;

  abstract roomExists(roomId: string): Promise<boolean>;
  abstract exportYjs(roomId: string): Promise<Uint8Array<ArrayBuffer> | null>;
  abstract disconnectRoom(roomId: string): Promise<void>;

  /** A room that does not exist, or no Liveblocks key, is not an error. */
  abstract deleteRoom(roomId: string): Promise<void>;
}
