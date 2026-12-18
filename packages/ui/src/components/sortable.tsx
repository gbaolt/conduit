'use client';

import { reorderList } from '@conduit/ui/lib/reorder';
import { cn } from '@conduit/ui/lib/utils';
import {
  type Active,
  type Announcements,
  closestCenter,
  closestCorners,
  defaultDropAnimationSideEffects,
  DndContext,
  type DndContextProps,
  type DragEndEvent,
  type DraggableAttributes,
  type DraggableSyntheticListeners,
  DragOverlay,
  type DragStartEvent,
  type DropAnimation,
  KeyboardSensor,
  MouseSensor,
  type Over,
  type ScreenReaderInstructions,
  TouchSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  restrictToHorizontalAxis,
  restrictToParentElement,
  restrictToVerticalAxis,
} from '@dnd-kit/modifiers';
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
  type SortableContextProps,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS, isKeyboardEvent } from '@dnd-kit/utilities';
import { createParts } from '@ui-sdk/react/primitive';
import {
  mergeProps,
  renderElement,
  type RenderProp,
} from '@ui-sdk/react/primitive';
import * as React from 'react';
import * as ReactDOM from 'react-dom';

const orientationConfig = {
  vertical: {
    modifiers: [restrictToVerticalAxis, restrictToParentElement],
    strategy: verticalListSortingStrategy,
    collisionDetection: closestCenter,
  },
  horizontal: {
    modifiers: [restrictToHorizontalAxis, restrictToParentElement],
    strategy: horizontalListSortingStrategy,
    collisionDetection: closestCenter,
  },
  mixed: {
    modifiers: [restrictToParentElement],
    strategy: undefined,
    collisionDetection: closestCorners,
  },
};

const orientationKeys = {
  vertical: 'up and down arrow keys',
  horizontal: 'left and right arrow keys',
  mixed: 'arrow keys',
};

const { Root: ReorderList, Item: ReorderItem } = createParts(reorderList, {
  root: 'div',
  item: 'div',
});

const ROOT_NAME = 'Sortable';
const CONTENT_NAME = 'SortableContent';
const ITEM_NAME = 'SortableItem';
const ITEM_HANDLE_NAME = 'SortableItemHandle';
const OVERLAY_NAME = 'SortableOverlay';

interface SortableRootContextValue<T> {
  id: string;
  items: UniqueIdentifier[];
  modifiers: DndContextProps['modifiers'];
  strategy: SortableContextProps['strategy'];
  activeId: UniqueIdentifier | null;
  setActiveId: (id: UniqueIdentifier | null) => void;
  getItemValue: (item: T) => UniqueIdentifier;
  flatCursor: boolean;
}

const SortableRootContext =
  React.createContext<SortableRootContextValue<unknown> | null>(null);

function useSortableContext(consumerName: string) {
  const context = React.useContext(SortableRootContext);
  if (!context) {
    throw new Error(`\`${consumerName}\` must be used within \`${ROOT_NAME}\``);
  }
  return context;
}

interface GetItemValue<T> {
  /**
   * Callback that returns a unique identifier for each sortable item. Required for array of objects.
   * @example getItemValue={(item) => item.id}
   */
  getItemValue: (item: T) => UniqueIdentifier;
}

type SortableProps<T> = DndContextProps &
  (T extends object ? GetItemValue<T> : Partial<GetItemValue<T>>) & {
    label: string;
    value: T[];
    onValueChange?: (items: T[]) => void;
    onMove?: (
      event: DragEndEvent & { activeIndex: number; overIndex: number }
    ) => void;
    strategy?: SortableContextProps['strategy'];
    orientation?: 'horizontal' | 'vertical' | 'mixed';
    flatCursor?: boolean;
    getItemLabel?: (item: T) => string;
  };

function useSortableAnnouncements<T>({
  value,
  getItemValue,
  getItemLabel: getItemLabelProp,
  orientation,
}: {
  value: T[];
  getItemValue: (item: T) => UniqueIdentifier;
  getItemLabel?: (item: T) => string;
  orientation: keyof typeof orientationKeys;
}) {
  const isKeyboardDragRef = React.useRef(false);
  const overIndexRef = React.useRef<number | undefined>(undefined);

  const announcements: Announcements = React.useMemo(() => {
    const total = value.length;

    function getLabel(id: UniqueIdentifier) {
      const item = value.find((item) => getItemValue(item) === id);
      if (item === undefined || !getItemLabelProp) return String(id);
      return getItemLabelProp(item);
    }

    function getIndex(entry: Active | Over | null): number | undefined {
      return entry?.data.current?.sortable?.index;
    }

    // Another draggable sharing this context is not in the list, so the list says nothing about it.
    const inList = (id: UniqueIdentifier) =>
      value.some((item) => getItemValue(item) === id);

    return {
      onDragStart({ active }) {
        if (!inList(active.id)) return undefined;
        const index = getIndex(active) ?? 0;
        overIndexRef.current = index;
        const message = `Grabbed ${getLabel(active.id)}, position ${index + 1} of ${total}.`;
        if (!isKeyboardDragRef.current) return message;
        return `${message} Use the ${orientationKeys[orientation]} to move it, Space or Enter to drop it, or Escape to cancel.`;
      },
      onDragOver({ active, over }) {
        if (!inList(active.id)) return undefined;
        const overIndex = getIndex(over);
        if (overIndex === overIndexRef.current) return undefined;
        overIndexRef.current = overIndex;
        if (overIndex === undefined) {
          return `${getLabel(active.id)} is outside the list.`;
        }
        return `${getLabel(active.id)}, position ${overIndex + 1} of ${total}.`;
      },
      onDragEnd({ active, over }) {
        if (!inList(active.id)) return undefined;
        const overIndex = getIndex(over);
        if (overIndex === undefined) {
          return `Dropped ${getLabel(active.id)}. It stays at position ${(getIndex(active) ?? 0) + 1} of ${total}.`;
        }
        return `Dropped ${getLabel(active.id)} at position ${overIndex + 1} of ${total}.`;
      },
      onDragCancel({ active }) {
        if (!inList(active.id)) return undefined;
        return `Cancelled. ${getLabel(active.id)} is back at position ${(getIndex(active) ?? 0) + 1} of ${total}.`;
      },
    };
  }, [value, getItemValue, getItemLabelProp, orientation]);

  const screenReaderInstructions: ScreenReaderInstructions = React.useMemo(
    () => ({
      draggable: `To pick up an item, press Space or Enter. Use the ${orientationKeys[orientation]} to move it, Space or Enter to drop it, or Escape to cancel.`,
    }),
    [orientation]
  );

  return { announcements, screenReaderInstructions, isKeyboardDragRef };
}

function Sortable<T>({
  label,
  value,
  onValueChange,
  collisionDetection,
  modifiers,
  strategy,
  onMove,
  orientation = 'vertical',
  flatCursor = false,
  getItemValue: getItemValueProp,
  getItemLabel: getItemLabelProp,
  accessibility,
  onDragStart: onDragStartProp,
  onDragEnd: onDragEndProp,
  onDragCancel: onDragCancelProp,
  ...props
}: SortableProps<T>) {
  const id = React.useId();
  const [activeId, setActiveId] = React.useState<UniqueIdentifier | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 4 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  // A lookup in a module constant, so it is already stable.
  const config = orientationConfig[orientation];

  const getItemValue = React.useCallback(
    (item: T): UniqueIdentifier => {
      if (typeof item === 'object' && !getItemValueProp) {
        throw new Error(
          '`getItemValue` is required when using array of objects'
        );
      }
      return getItemValueProp
        ? getItemValueProp(item)
        : (item as UniqueIdentifier);
    },
    [getItemValueProp]
  );

  const items = React.useMemo(() => {
    return value.map((item) => getItemValue(item));
  }, [value, getItemValue]);

  const { announcements, screenReaderInstructions, isKeyboardDragRef } =
    useSortableAnnouncements({
      value,
      getItemValue,
      getItemLabel: getItemLabelProp,
      orientation,
    });

  const onDragStart = React.useCallback(
    (event: DragStartEvent) => {
      onDragStartProp?.(event);

      isKeyboardDragRef.current = isKeyboardEvent(event.activatorEvent);
      setActiveId(event.active.id);
    },
    [onDragStartProp, isKeyboardDragRef]
  );

  const onDragEnd = React.useCallback(
    (event: DragEndEvent) => {
      onDragEndProp?.(event);
      setActiveId(null);

      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const activeIndex = value.findIndex(
        (item) => getItemValue(item) === active.id
      );
      const overIndex = value.findIndex(
        (item) => getItemValue(item) === over.id
      );
      if (activeIndex === -1 || overIndex === -1) return;

      if (onMove) {
        onMove({ ...event, activeIndex, overIndex });
      } else {
        onValueChange?.(arrayMove(value, activeIndex, overIndex));
      }
    },
    [value, onValueChange, onMove, getItemValue, onDragEndProp]
  );

  const onDragCancel = React.useCallback(
    (event: DragEndEvent) => {
      onDragCancelProp?.(event);
      setActiveId(null);
    },
    [onDragCancelProp]
  );

  const contextValue = React.useMemo(
    () => ({
      id,
      items,
      modifiers: modifiers ?? config.modifiers,
      strategy: strategy ?? config.strategy,
      activeId,
      setActiveId,
      getItemValue,
      flatCursor,
    }),
    [
      id,
      items,
      modifiers,
      strategy,
      config.modifiers,
      config.strategy,
      activeId,
      getItemValue,
      flatCursor,
    ]
  );

  return (
    <SortableRootContext.Provider
      value={contextValue as SortableRootContextValue<unknown>}
    >
      <ReorderList
        className="contents"
        aria-label={label}
        value={items.map(String)}
        items={value.map((item, index) => ({
          value: String(items[index]),
          label: getItemLabelProp?.(item) ?? String(items[index]),
        }))}
        disabled={
          !onValueChange || items.length < 2 || !!onMove || activeId !== null
        }
        onValueChange={(order) => {
          const byKey = new Map(
            value.map((item, index) => [String(items[index]), item])
          );
          onValueChange?.(order.map((key) => byKey.get(key)!));
        }}
      >
        <DndContext
          collisionDetection={collisionDetection ?? config.collisionDetection}
          modifiers={modifiers ?? config.modifiers}
          sensors={sensors}
          {...props}
          id={id}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={onDragCancel}
          accessibility={{
            announcements,
            screenReaderInstructions,
            ...accessibility,
          }}
        />
      </ReorderList>
    </SortableRootContext.Provider>
  );
}

const SortableContentContext = React.createContext<boolean>(false);

interface SortableContentProps extends React.ComponentProps<'div'> {
  render?: RenderProp<{ slot: string }>;
  strategy?: SortableContextProps['strategy'];
  children: React.ReactNode;
  withoutSlot?: boolean;
}

function SortableContent({
  strategy: strategyProp,
  withoutSlot,
  children,
  className,
  render,
  ...props
}: SortableContentProps) {
  const context = useSortableContext(CONTENT_NAME);

  const state = { slot: 'sortable-content' };

  return (
    <SortableContentContext.Provider value={true}>
      <SortableContext
        items={context.items}
        strategy={strategyProp ?? context.strategy}
      >
        {withoutSlot
          ? children
          : renderElement(
              'div',
              mergeProps(
                { 'data-slot': state.slot, className, children },
                props
              ),
              render,
              state
            )}
      </SortableContext>
    </SortableContentContext.Provider>
  );
}

interface SortableItemContextValue {
  id: string;
  attributes: DraggableAttributes;
  listeners: DraggableSyntheticListeners | undefined;
  setActivatorNodeRef: (node: HTMLElement | null) => void;
  isDragging?: boolean;
  disabled?: boolean;
}

const SortableItemContext =
  React.createContext<SortableItemContextValue | null>(null);

function useSortableItemContext(consumerName: string) {
  const context = React.useContext(SortableItemContext);
  if (!context) {
    throw new Error(`\`${consumerName}\` must be used within \`${ITEM_NAME}\``);
  }
  return context;
}

interface SortableItemState {
  slot: string;
  disabled: boolean;
  dragging: boolean;
}

interface SortableItemProps extends React.ComponentProps<'div'> {
  render?: RenderProp<SortableItemState>;
  value: UniqueIdentifier;
  asHandle?: boolean;
  disabled?: boolean;
}

function SortableItem({
  value,
  style,
  asHandle,
  disabled,
  className,
  render,
  ref,
  id: idProp,
  ...props
}: SortableItemProps) {
  const inSortableContent = React.useContext(SortableContentContext);
  const inSortableOverlay = React.useContext(SortableOverlayContext);

  if (!inSortableContent && !inSortableOverlay) {
    throw new Error(
      `\`${ITEM_NAME}\` must be used within \`${CONTENT_NAME}\` or \`${OVERLAY_NAME}\``
    );
  }

  if (value === '') {
    throw new Error(`\`${ITEM_NAME}\` value cannot be an empty string`);
  }

  const context = useSortableContext(ITEM_NAME);
  const instanceId = React.useId();
  const id = idProp ?? instanceId;
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: value, disabled });

  const onNodeRefChange = React.useCallback(
    (node: HTMLElement | null) => {
      setNodeRef(node);
      if (asHandle && !disabled) setActivatorNodeRef(node);
    },
    [disabled, asHandle, setNodeRef, setActivatorNodeRef]
  );

  const composedStyle = React.useMemo<React.CSSProperties>(() => {
    return {
      transform: CSS.Translate.toString(transform),
      transition,
      ...style,
    };
  }, [transform, transition, style]);

  const itemContext = React.useMemo<SortableItemContextValue>(
    () => ({
      id,
      attributes,
      listeners,
      setActivatorNodeRef,
      isDragging,
      disabled,
    }),
    [id, attributes, listeners, setActivatorNodeRef, isDragging, disabled]
  );

  // mergeProps skips undefined values, so drop the attributes the caller sets,
  // even to undefined, as the group in room-dnd does with aria-pressed.
  const handleProps =
    asHandle && !disabled
      ? {
          ...Object.fromEntries(
            Object.entries(attributes).filter(([key]) => !(key in props))
          ),
          ...listeners,
        }
      : {};

  const state: SortableItemState = {
    slot: 'sortable-item',
    disabled: !!disabled,
    dragging: isDragging,
  };

  const element = renderElement(
    'div',
    mergeProps(
      {
        'data-slot': state.slot,
        'data-disabled': state.disabled ? '' : undefined,
        'data-dragging': state.dragging ? '' : undefined,
        id,
        ref: onNodeRefChange,
        style: composedStyle,
        className: cn(
          'focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-hidden',
          {
            'touch-none select-none': asHandle,
            'cursor-default': context.flatCursor,
            'data-dragging:cursor-grabbing': !context.flatCursor,
            'cursor-grab': !isDragging && asHandle && !context.flatCursor,
            'opacity-50': isDragging,
            'pointer-events-none opacity-50': disabled,
          },
          className
        ),
      },
      // The caller's props come last, so it can replace an attribute such as the handle's button role.
      handleProps,
      { ...props, ref }
    ),
    render,
    state
  );

  return (
    <SortableItemContext.Provider value={itemContext}>
      {inSortableOverlay ? (
        element
      ) : (
        <ReorderItem value={String(value)} render={element} />
      )}
    </SortableItemContext.Provider>
  );
}

interface SortableItemHandleProps extends React.ComponentProps<'button'> {
  render?: RenderProp<SortableItemState>;
}

function SortableItemHandle({
  disabled,
  className,
  render,
  ref,
  ...props
}: SortableItemHandleProps) {
  const context = useSortableContext(ITEM_HANDLE_NAME);
  const itemContext = useSortableItemContext(ITEM_HANDLE_NAME);

  const isDisabled = disabled ?? itemContext.disabled;

  const { setActivatorNodeRef } = itemContext;

  const onActivatorNodeRef = React.useCallback(
    (node: HTMLElement | null) => {
      if (isDisabled) return;
      setActivatorNodeRef(node);
    },
    [isDisabled, setActivatorNodeRef]
  );

  const handleProps = isDisabled
    ? undefined
    : { ...itemContext.attributes, ...itemContext.listeners };

  const state: SortableItemState = {
    slot: 'sortable-item-handle',
    disabled: !!isDisabled,
    dragging: !!itemContext.isDragging,
  };

  return renderElement(
    'button',
    mergeProps(
      {
        'data-slot': state.slot,
        'data-disabled': state.disabled ? '' : undefined,
        'data-dragging': state.dragging ? '' : undefined,
        type: 'button',
        'aria-controls': itemContext.id,
        ref: onActivatorNodeRef,
        disabled: isDisabled,
        className: cn(
          'select-none disabled:pointer-events-none disabled:opacity-50',
          context.flatCursor
            ? 'cursor-default'
            : 'cursor-grab data-dragging:cursor-grabbing',
          className
        ),
      },
      { ...props, ref },
      handleProps ?? {}
    ),
    render,
    state
  );
}

const SortableOverlayContext = React.createContext(false);

const subscribeNoop = () => () => {};

function useIsHydrated() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

const dropAnimation: DropAnimation = {
  sideEffects: defaultDropAnimationSideEffects({
    styles: {
      active: {
        opacity: '0.4',
      },
    },
  }),
};

interface SortableOverlayProps extends Omit<
  React.ComponentProps<typeof DragOverlay>,
  'children'
> {
  container?: Element | DocumentFragment | null;
  children?:
    | ((params: { value: UniqueIdentifier }) => React.ReactNode)
    | React.ReactNode;
}

function SortableOverlay({
  container: containerProp,
  children,
  ...props
}: SortableOverlayProps) {
  const context = useSortableContext(OVERLAY_NAME);

  const mounted = useIsHydrated();

  const container =
    containerProp ?? (mounted ? globalThis.document?.body : null);

  if (!container) return null;

  return ReactDOM.createPortal(
    <DragOverlay
      dropAnimation={dropAnimation}
      modifiers={context.modifiers}
      className={cn(!context.flatCursor && 'cursor-grabbing')}
      {...props}
    >
      <SortableOverlayContext.Provider value={true}>
        {context.activeId &&
          (typeof children === 'function'
            ? children({ value: context.activeId })
            : children)}
      </SortableOverlayContext.Provider>
    </DragOverlay>,
    container
  );
}

export {
  Sortable,
  SortableContent,
  SortableItem,
  SortableItemHandle,
  SortableOverlay,
  type SortableProps,
};
