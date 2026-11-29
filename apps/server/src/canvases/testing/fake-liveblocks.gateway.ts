import type {
  LiveblocksPermission,
  LiveblocksPort,
  LiveblocksUserInfo,
} from '@/canvases/domain/liveblocks.port';

/** Liveblocks in memory. `grants` records every token it minted, and `deletedRooms` every room it removed. */
export class FakeLiveblocksGateway implements LiveblocksPort {
  readonly grants: {
    userId: string;
    userInfo: LiveblocksUserInfo;
    roomId: string;
    permissions: LiveblocksPermission[];
  }[] = [];
  readonly deletedRooms: string[] = [];
  readonly disconnectedRooms: string[] = [];
  readonly rooms = new Map<string, Uint8Array<ArrayBuffer>>();
  readonly connectedRooms = new Set<string>();
  readonly storageDocuments = new Set<string>();

  constructor(readonly enabled = true) {}

  authorize(
    userId: string,
    userInfo: LiveblocksUserInfo,
    roomId: string,
    permissions: LiveblocksPermission[]
  ) {
    if (
      permissions.includes('room:read') &&
      permissions.includes('room:write')
    ) {
      return Promise.reject(
        new Error('Liveblocks forbids passing both room:read and room:write.')
      );
    }
    this.grants.push({ userId, userInfo, roomId, permissions });
    return Promise.resolve(`token-${this.grants.length}`);
  }

  deleteRoom(roomId: string) {
    this.deletedRooms.push(roomId);
    this.rooms.delete(roomId);
    this.connectedRooms.delete(roomId);
    this.storageDocuments.delete(roomId);
    return Promise.resolve();
  }

  roomExists(roomId: string) {
    return Promise.resolve(
      this.rooms.has(roomId) ||
        this.storageDocuments.has(roomId) ||
        this.connectedRooms.has(roomId)
    );
  }

  exportYjs(roomId: string) {
    return Promise.resolve(this.rooms.get(roomId) ?? null);
  }

  disconnectRoom(roomId: string) {
    this.disconnectedRooms.push(roomId);
    this.connectedRooms.delete(roomId);
    this.storageDocuments.delete(roomId);
    return Promise.resolve();
  }
}
