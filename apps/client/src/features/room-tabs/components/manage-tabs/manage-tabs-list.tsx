'use client';

import { Button } from '@conduit/ui/components/button';
import {
  Sortable,
  SortableContent,
  SortableItem,
  SortableItemHandle,
} from '@conduit/ui/components/sortable';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@conduit/ui/components/tooltip';
import { Twemoji } from '@conduit/ui/components/twemoji';
import { cn } from '@conduit/ui/lib/utils';
import {
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import {
  IconEye,
  IconEyeOff,
  IconFiles,
  IconFolder,
  IconGripVertical,
  IconLayoutBoard,
  IconLink,
  IconMessageCircle,
  IconTrash,
} from '@tabler/icons-react';
import type { ComponentProps } from 'react';

import { useDialogKeyboardDrag } from '../../hooks/use-dialog-keyboard-drag';
import {
  roomTabCan,
  type RoomTabRow,
  roomTabTitle,
} from '../../lib/room-tab-rows';

function ManageTabsIcon({ row }: { row: RoomTabRow }) {
  const emoji =
    (row.kind === 'canvas' && row.canvas.icon) ||
    (row.kind === 'link' && row.bookmark.emoji);
  if (emoji) return <Twemoji className="size-4 shrink-0">{emoji}</Twemoji>;

  const Icon = {
    messages: IconMessageCircle,
    files: IconFiles,
    canvas: IconLayoutBoard,
    folder: IconFolder,
    link: IconLink,
  }[row.kind];
  return <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />;
}

function ManageTabsAction({
  label,
  ...props
}: ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            {...props}
          />
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Holds the place of a control a row lacks, so icons and actions line up across rows. */
function ManageTabsSlot() {
  return <span aria-hidden className="size-7 shrink-0" />;
}

/** What a viewer who may edit tabs can do. Without it the list only shows the tabs. */
export type ManageTabsEdit = {
  reorder: (rows: RoomTabRow[]) => void;
  toggleHidden: (row: RoomTabRow) => void;
  remove: (row: RoomTabRow) => void;
};

/** One tab: a drag handle, its icon and name, a muted "Hidden" label, and hide and delete on hover. */
function ManageTabsRow({
  row,
  edit,
  className,
  ...props
}: ComponentProps<'div'> & { row: RoomTabRow; edit: ManageTabsEdit | null }) {
  const title = roomTabTitle(row);

  return (
    <div
      data-tab={row.key}
      data-hidden={row.hidden || undefined}
      className={cn(
        'group/manage-tab bg-card flex min-h-11 min-w-0 items-center gap-2 px-3 py-1.5',
        className
      )}
      {...props}
    >
      {edit &&
        (roomTabCan.move(row) ? (
          <SortableItemHandle
            aria-label={`Move ${title}`}
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground"
              />
            }
          >
            <IconGripVertical />
          </SortableItemHandle>
        ) : (
          <ManageTabsSlot />
        ))}
      <ManageTabsIcon row={row} />
      <p className="group-data-hidden/manage-tab:text-muted-foreground min-w-0 flex-1 truncate text-sm">
        {title}
      </p>
      {row.hidden && (
        <span className="text-muted-foreground shrink-0 text-xs">Hidden</span>
      )}
      {edit && (
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 ease-out group-focus-within/manage-tab:opacity-100 group-hover/manage-tab:opacity-100 has-data-open:opacity-100 [@media(hover:none)]:opacity-100">
          {roomTabCan.hide(row) ? (
            <ManageTabsAction
              label={row.hidden ? `Show ${title}` : `Hide ${title}`}
              onClick={() => edit.toggleHidden(row)}
            >
              {row.hidden ? <IconEye /> : <IconEyeOff />}
            </ManageTabsAction>
          ) : (
            <ManageTabsSlot />
          )}
          {roomTabCan.delete(row) ? (
            <ManageTabsAction
              label={`Delete ${title}`}
              className="hover:text-destructive"
              onClick={() => edit.remove(row)}
            >
              <IconTrash />
            </ManageTabsAction>
          ) : (
            <ManageTabsSlot />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The room's tabs as a list. Messages stays first; every other row drags by its handle into a new order, with the
 * mouse, a touch long-press, or the keyboard.
 */
export function ManageTabsList({
  rows,
  edit,
}: {
  rows: RoomTabRow[];
  edit: ManageTabsEdit | null;
}) {
  const sensors = useSensors(
    // A press that moves less than this is still a click on a row's buttons.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  const { ref, ...keyboardDrag } = useDialogKeyboardDrag<HTMLDivElement>();
  const pinned = rows.filter((row) => !roomTabCan.move(row));
  const movable = rows.filter(roomTabCan.move);

  return (
    <div
      ref={ref}
      className="divide-border bg-card flex flex-col divide-y overflow-hidden rounded-lg border"
    >
      {pinned.map((row) => (
        <ManageTabsRow key={row.key} row={row} edit={edit} />
      ))}
      <Sortable
        label="Manage tab order"
        value={movable}
        getItemValue={(row: RoomTabRow) => row.key}
        getItemLabel={roomTabTitle}
        onValueChange={
          edit ? (next) => edit.reorder([...pinned, ...next]) : undefined
        }
        sensors={sensors}
        {...keyboardDrag}
      >
        <SortableContent className="divide-border flex flex-col divide-y">
          {movable.map((row) => (
            <SortableItem
              key={row.key}
              value={row.key}
              className="data-dragging:ring-foreground/10 data-dragging:relative data-dragging:z-10 data-dragging:opacity-100 data-dragging:shadow-md data-dragging:ring-1"
              render={<ManageTabsRow row={row} edit={edit} />}
            />
          ))}
        </SortableContent>
      </Sortable>
    </div>
  );
}
