import { z } from 'zod';

/** Maximum tabs per room (visible and hidden combined, Messages included). */
export const MAX_ROOM_TABS = 15;

/** Maximum folders and bookmark items combined per room. */
export const MAX_ROOM_BOOKMARKS = 100;

export const ROOM_FOLDER_NAME_MAX = 60;
export const ROOM_BOOKMARK_TITLE_MAX = 120;
export const ROOM_BOOKMARK_EMOJI_MAX = 16;
export const ROOM_BOOKMARK_URL_MAX = 2048;

export type RoomTabKey =
  | 'messages'
  | 'files'
  | `canvas:${string}`
  | `folder:${string}`
  | `link:${string}`;

const ROOM_TAB_KEY_PATTERN = /^(?:messages|files|(?:canvas|folder|link):.+)$/;

export function isRoomTabKey(value: string): value is RoomTabKey {
  return ROOM_TAB_KEY_PATTERN.test(value);
}

export const RoomTabKeySchema = z
  .string()
  .refine(isRoomTabKey, 'Invalid tab key.');

export const RoomTabLayoutSchema = z.object({
  order: z.array(RoomTabKeySchema),
  hidden: z.array(RoomTabKeySchema),
});
export type RoomTabLayout = z.infer<typeof RoomTabLayoutSchema>;

export const RoomBookmarkKindSchema = z.enum(['link', 'canvas', 'file']);
export type RoomBookmarkKind = z.infer<typeof RoomBookmarkKindSchema>;

export const RoomBookmarkAuthorSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export const RoomBookmarkSchema = z.object({
  id: z.string(),
  roomId: z.string(),
  folderId: z.string().nullable(),
  kind: RoomBookmarkKindSchema,
  title: z.string(),
  emoji: z.string().nullable(),
  url: z.string().nullable(),
  canvasId: z.string().nullable(),
  fileId: z.string().nullable(),
  position: z.number().int(),
  createdBy: RoomBookmarkAuthorSchema,
  createdAt: z.coerce.date(),
});
export type RoomBookmark = z.infer<typeof RoomBookmarkSchema>;

export const RoomFolderSchema = z.object({
  id: z.string(),
  roomId: z.string(),
  name: z.string(),
  createdAt: z.coerce.date(),
});
export type RoomFolder = z.infer<typeof RoomFolderSchema>;

export const RoomTabsStateSchema = z.object({
  layout: RoomTabLayoutSchema,
  folders: z.array(RoomFolderSchema),
  bookmarks: z.array(RoomBookmarkSchema),
});
export type RoomTabsState = z.infer<typeof RoomTabsStateSchema>;

export const RoomFolderNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a folder name.')
  .max(
    ROOM_FOLDER_NAME_MAX,
    `Use ${ROOM_FOLDER_NAME_MAX} characters or fewer.`
  );

export const RoomBookmarkTitleSchema = z
  .string()
  .trim()
  .min(1, 'Enter a title.')
  .max(
    ROOM_BOOKMARK_TITLE_MAX,
    `Use ${ROOM_BOOKMARK_TITLE_MAX} characters or fewer.`
  );

export const RoomBookmarkEmojiSchema = z
  .string()
  .trim()
  .min(1)
  .max(ROOM_BOOKMARK_EMOJI_MAX);

export const RoomBookmarkUrlSchema = z
  .string()
  .trim()
  .max(
    ROOM_BOOKMARK_URL_MAX,
    `Use ${ROOM_BOOKMARK_URL_MAX} characters or fewer.`
  )
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Enter an http or https URL.');

export const SetRoomTabLayoutInputSchema = z.object({
  roomId: z.string(),
  order: z.array(RoomTabKeySchema).max(MAX_ROOM_TABS),
  hidden: z.array(RoomTabKeySchema).max(MAX_ROOM_TABS),
});
export type SetRoomTabLayoutInput = z.infer<typeof SetRoomTabLayoutInputSchema>;

export const CreateRoomFolderInputSchema = z.object({
  roomId: z.string(),
  name: RoomFolderNameSchema,
});
export type CreateRoomFolderInput = z.infer<typeof CreateRoomFolderInputSchema>;

export const RenameRoomFolderInputSchema = z.object({
  folderId: z.string(),
  name: RoomFolderNameSchema,
});
export type RenameRoomFolderInput = z.infer<typeof RenameRoomFolderInputSchema>;

export const RoomFolderIdInputSchema = z.object({
  folderId: z.string(),
});

export const AddRoomBookmarkInputSchema = z
  .object({
    roomId: z.string(),
    folderId: z.string().nullable().default(null),
    kind: RoomBookmarkKindSchema,
    url: RoomBookmarkUrlSchema.optional(),
    canvasId: z.string().optional(),
    fileId: z.string().optional(),
    title: RoomBookmarkTitleSchema.optional(),
    emoji: RoomBookmarkEmojiSchema.nullable().optional(),
  })
  .superRefine((input, ctx) => {
    if (input.kind === 'link' && !input.url) {
      ctx.addIssue({
        code: 'custom',
        path: ['url'],
        message: 'A link bookmark requires a URL.',
      });
    }
    if (input.kind === 'canvas' && !input.canvasId) {
      ctx.addIssue({
        code: 'custom',
        path: ['canvasId'],
        message: 'A canvas bookmark requires a canvasId.',
      });
    }
    if (input.kind === 'file' && !input.fileId) {
      ctx.addIssue({
        code: 'custom',
        path: ['fileId'],
        message: 'A file bookmark requires a fileId.',
      });
    }
  });
export type AddRoomBookmarkInput = z.infer<typeof AddRoomBookmarkInputSchema>;

export const UpdateRoomBookmarkInputSchema = z.object({
  bookmarkId: z.string(),
  title: RoomBookmarkTitleSchema.optional(),
  emoji: RoomBookmarkEmojiSchema.nullable().optional(),
  url: RoomBookmarkUrlSchema.optional(),
});
export type UpdateRoomBookmarkInput = z.infer<
  typeof UpdateRoomBookmarkInputSchema
>;

export const MoveRoomBookmarkInputSchema = z.object({
  bookmarkId: z.string(),
  folderId: z.string().nullable(),
  position: z.number().int().min(0),
});
export type MoveRoomBookmarkInput = z.infer<typeof MoveRoomBookmarkInputSchema>;

export const RoomBookmarkIdInputSchema = z.object({
  bookmarkId: z.string(),
});
