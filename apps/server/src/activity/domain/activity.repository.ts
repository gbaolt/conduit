/** A conversation, or one thread of it. `parentId` is an empty string for the conversation itself. */
export type ConversationScope = {
  roomId: string;
  userId: string;
  parentId: string;
};

/** One save of a draft: the text, and the device and revision that order it among that device's saves. */
export type DraftSave = { body: string; deviceId: string; revision: number };

/** No draft: an empty body, saved by no device. */
export const NO_DRAFT: DraftSave = { body: '', deviceId: '', revision: 0 };

/** What members are doing: reading, drafting, typing, and being online. Callers check channel access first. */
export abstract class ActivityRepository {
  /**
   * Moves the member's read position forward to the message, and never backward, so a late or repeated call
   * changes nothing. Returns false when the message is not in the channel.
   */
  abstract markRead(input: {
    roomId: string;
    userId: string;
    messageId: string;
  }): Promise<boolean>;

  /**
   * Moves the member's read position in each room forward to the room's latest message, and never backward.
   * Skips rooms the member is not in, in another workspace, or with no message yet.
   */
  abstract markRoomsRead(input: {
    userId: string;
    organizationId: string;
    roomIds: string[];
  }): Promise<void>;

  /** The draft and the save that wrote it, or `NO_DRAFT`. */
  abstract getDraft(scope: ConversationScope): Promise<DraftSave>;

  /**
   * Stores the draft unless the stored one came from the same device at a later revision. A repeat of the
   * same revision stores again, so a retried save is harmless. An empty body
   * stays stored as an empty draft, so a late save from before it cannot bring the text back.
   */
  abstract saveDraft(scope: ConversationScope, save: DraftSave): Promise<void>;

  abstract setTyping(scope: ConversationScope, until: Date): Promise<void>;

  abstract recordHeartbeat(input: {
    organizationId: string;
    userId: string;
    away: boolean;
    at: Date;
  }): Promise<void>;
}
