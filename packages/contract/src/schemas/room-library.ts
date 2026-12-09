import { z } from 'zod';

import { CanvasSchema } from '@/schemas/canvases';
import { ListedFileSchema } from '@/schemas/files';

export const RoomLibraryFilterSchema = z.enum([
  'all',
  'files',
  'media',
  'links',
]);
export type RoomLibraryFilter = z.infer<typeof RoomLibraryFilterSchema>;

export const RoomLibrarySortSchema = z.enum(['newest', 'oldest']);
export type RoomLibrarySort = z.infer<typeof RoomLibrarySortSchema>;

export const ROOM_LIBRARY_QUERY_MAX = 100;
export const ROOM_LIBRARY_PAGE_DEFAULT = 30;
export const ROOM_LIBRARY_PAGE_MAX = 100;

export const ListRoomLibraryInputSchema = z.object({
  roomId: z.string(),
  filter: RoomLibraryFilterSchema.default('all'),
  query: z.string().trim().max(ROOM_LIBRARY_QUERY_MAX).optional(),
  sort: RoomLibrarySortSchema.default('newest'),
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(ROOM_LIBRARY_PAGE_MAX).optional(),
});
export type ListRoomLibraryInput = z.infer<typeof ListRoomLibraryInputSchema>;

export const LibrarySharerSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export const LibraryItemSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('file'),
    file: ListedFileSchema,
  }),
  z.object({
    kind: z.literal('canvas'),
    canvas: CanvasSchema,
    sharedBy: LibrarySharerSchema,
    sharedAt: z.coerce.date(),
  }),
  z.object({
    kind: z.literal('link'),
    url: z.string(),
    title: z.string().nullable(),
    domain: z.string(),
    messageId: z.string(),
    sharedBy: LibrarySharerSchema,
    sharedAt: z.coerce.date(),
  }),
]);
export type LibraryItem = z.infer<typeof LibraryItemSchema>;

export const ListRoomLibraryOutputSchema = z.object({
  items: z.array(LibraryItemSchema),
  nextCursor: z.string().nullable(),
});
export type ListRoomLibraryOutput = z.infer<typeof ListRoomLibraryOutputSchema>;
