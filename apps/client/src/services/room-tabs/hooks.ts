'use client';

import { isRoomTabKey, type RoomTabsState } from '@conduit/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { orpc } from '@/lib/orpc';
import { roomCanvasesQuery } from '@/services/canvases/queries';

import { roomTabsQuery } from './queries';

function useInvalidateRoomTabs() {
  const queryClient = useQueryClient();

  // Bookmarking or removing a canvas changes which canvases the channel lists as tabs.
  return async (roomId?: string, options?: { canvases?: boolean }) => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: roomId
          ? roomTabsQuery(roomId).queryKey
          : orpc.roomTabs.get.key(),
      }),
      options?.canvases &&
        queryClient.invalidateQueries({
          queryKey: roomId
            ? roomCanvasesQuery(roomId).queryKey
            : orpc.canvases.listRoomCanvases.key(),
        }),
    ]);
  };
}

export function useSetRoomTabLayout() {
  const queryClient = useQueryClient();

  return useMutation(
    orpc.roomTabs.setLayout.mutationOptions({
      onMutate: async (input) => {
        const queryKey = roomTabsQuery(input.roomId).queryKey;
        await queryClient.cancelQueries({ queryKey });
        const previous = queryClient.getQueryData<RoomTabsState>(queryKey);
        queryClient.setQueryData<RoomTabsState>(
          queryKey,
          (current) =>
            current && {
              ...current,
              layout: {
                order: input.order.filter(isRoomTabKey),
                hidden: input.hidden.filter(isRoomTabKey),
              },
            }
        );
        return { previous, queryKey };
      },
      onSuccess: (layout, input) => {
        queryClient.setQueryData<RoomTabsState>(
          roomTabsQuery(input.roomId).queryKey,
          (current) => current && { ...current, layout }
        );
      },
      onError: (error, _input, context) => {
        if (context?.previous !== undefined) {
          queryClient.setQueryData(context.queryKey, context.previous);
        }
        toast.error(error.message);
      },
      onSettled: (_data, _error, input) =>
        queryClient.invalidateQueries({
          queryKey: roomTabsQuery(input.roomId).queryKey,
        }),
    })
  );
}

export function useCreateRoomFolder() {
  const invalidate = useInvalidateRoomTabs();

  return useMutation(
    orpc.roomTabs.createFolder.mutationOptions({
      onSuccess: (_, { roomId }) => invalidate(roomId),
    })
  );
}

export function useRenameRoomFolder() {
  const invalidate = useInvalidateRoomTabs();

  return useMutation(
    orpc.roomTabs.renameFolder.mutationOptions({
      onSuccess: ({ roomId }) => invalidate(roomId),
    })
  );
}

/** Deleting a folder also removes its canvas bookmarks, so the channel's canvas list is refreshed too. */
export function useDeleteRoomFolder(roomId?: string) {
  const invalidate = useInvalidateRoomTabs();

  return useMutation(
    orpc.roomTabs.deleteFolder.mutationOptions({
      onSuccess: () => invalidate(roomId, { canvases: true }),
    })
  );
}

export function useAddRoomBookmark() {
  const invalidate = useInvalidateRoomTabs();

  return useMutation(
    orpc.roomTabs.addBookmark.mutationOptions({
      onSuccess: ({ roomId, kind }) =>
        invalidate(roomId, { canvases: kind === 'canvas' }),
    })
  );
}

export function useUpdateRoomBookmark() {
  const invalidate = useInvalidateRoomTabs();

  return useMutation(
    orpc.roomTabs.updateBookmark.mutationOptions({
      onSuccess: ({ roomId }) => invalidate(roomId),
    })
  );
}

export function useMoveRoomBookmark() {
  const invalidate = useInvalidateRoomTabs();

  return useMutation(
    orpc.roomTabs.moveBookmark.mutationOptions({
      onSuccess: ({ roomId, kind }) =>
        invalidate(roomId, { canvases: kind === 'canvas' }),
    })
  );
}

export function useRemoveRoomBookmark(roomId?: string) {
  const invalidate = useInvalidateRoomTabs();

  return useMutation(
    orpc.roomTabs.removeBookmark.mutationOptions({
      onSuccess: () => invalidate(roomId, { canvases: true }),
    })
  );
}
