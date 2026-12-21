'use client';

import { holdToDrag } from '@conduit/ui/lib/hold-drag';
import { reorderList } from '@conduit/ui/lib/reorder';
import { cn } from '@conduit/ui/lib/utils';
import {
  mergeProps,
  type PartProps,
  type PrimitiveHandle,
  renderElement,
  usePart,
  usePrimitive,
} from '@ui-sdk/react/primitive';
import {
  createContext,
  Fragment,
  isValidElement,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  use,
  useId,
} from 'react';

/** Marks an element inside an item whose presses never drag the item, like a nested drag or a menu button. */
const SKIP = '[data-sortable-skip]';

const INSTRUCTIONS = {
  vertical:
    'To pick up an item, press Space or Enter. Use the up and down arrow keys to move it, Space or Enter to drop it, or Escape to cancel.',
  horizontal:
    'To pick up an item, press Space or Enter. Use the left and right arrow keys to move it, Space or Enter to drop it, or Escape to cancel.',
};

type Orientation = keyof typeof INSTRUCTIONS;

type SortableContextValue = {
  handle: PrimitiveHandle<typeof reorderList>;
  keyboard: boolean;
  instructionsId: string | undefined;
};

const SortableContext = createContext<SortableContextValue | null>(null);
const SortableItemContext = createContext<string | null>(null);

function useSortable(name: string) {
  const context = use(SortableContext);
  if (!context) throw new Error(`\`${name}\` must be used within \`Sortable\``);
  return context;
}

/**
 * The children in the order a move in progress shows. Items are found by their React key, which must be their
 * `value`; anything else keeps its place.
 */
function arrange(children: ReactNode, order: string[]) {
  const nodes = flatten(children).map((node, index) =>
    isValidElement(node) && node.key !== null ? (
      node
    ) : (
      <Fragment key={`#${index}`}>{node}</Fragment>
    )
  );
  const keyOf = (node: ReactNode) =>
    isValidElement(node) ? String(node.key) : undefined;
  const byKey = new Map(nodes.map((node) => [keyOf(node), node]));
  const slots = order.filter((key) => byKey.has(key));
  let next = 0;
  return nodes.map((node) =>
    slots.includes(keyOf(node) ?? '') ? byKey.get(slots[next++]) : node
  );
}

function flatten(node: ReactNode): ReactNode[] {
  return Array.isArray(node) ? node.flatMap(flatten) : [node];
}

/** What an element that starts a drag takes: the press, and the keys when the list moves by keyboard. */
function dragProps(
  { handle, keyboard, instructionsId }: SortableContextValue,
  key: string,
  touch: 'hold' | 'press'
) {
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      const skip = (event.target as Element).closest(SKIP);
      if (skip && event.currentTarget.contains(skip)) return;
      const start = (down: globalThis.PointerEvent) =>
        handle.api.reorder.pointerdown(down, key);
      if (touch === 'hold' && event.pointerType === 'touch')
        holdToDrag(event.nativeEvent, start);
      else {
        start(event.nativeEvent);
        // Canceling pointerdown suppresses compatibility mousedown so a drag never starts text selection.
        if (
          event.pointerType !== 'touch' &&
          event.button === 0 &&
          !handle.instance.get().disabled
        )
          event.preventDefault();
      }
    },
    onKeyDown: keyboard
      ? (event: KeyboardEvent<HTMLElement>) => {
          // Keys on a control inside the item, like a link, stay with that control.
          if (event.target !== event.currentTarget) return;
          if (handle.api.reorder.keydown(event.nativeEvent, key))
            event.stopPropagation();
        }
      : undefined,
    'aria-describedby': instructionsId,
  };
}

type SortableProps<T> = Omit<
  PartProps<'div'>,
  'children' | 'className' | 'onChange'
> & {
  label: string;
  value: T[];
  getItemValue?: (item: T) => string;
  getItemLabel?: (item: T) => string;
  onValueChange?: (items: T[]) => void;
  orientation?: Orientation;
  /** Whether Space or Enter on an item picks it up. Turn it off where those keys already do something. */
  keyboard?: boolean;
  /** What a screen reader reads to describe how to move an item. Without the keyboard there is none unless given. */
  instructions?: string;
  className?: string;
  children: ReactNode;
};

/**
 * A list whose items drag into a new order with the mouse, a touch, or the keyboard. Each item is a
 * `SortableItem` whose React key is its `value`. An agent moves an item with `move(key, index)`.
 */
function Sortable<T>({
  label,
  value,
  getItemValue = String,
  getItemLabel,
  onValueChange,
  orientation = 'vertical',
  keyboard = true,
  instructions = keyboard ? INSTRUCTIONS[orientation] : undefined,
  className,
  children,
  ...props
}: SortableProps<T>) {
  const id = useId();
  const instructionsId = instructions ? id : undefined;
  const keys = value.map(getItemValue);
  const handle = usePrimitive(reorderList, {
    value: keys,
    items: value.map((item, index) => ({
      value: keys[index]!,
      label: getItemLabel?.(item) ?? keys[index]!,
    })),
    disabled: !onValueChange || keys.length < 2,
    orientation,
    onValueChange: (order) => {
      const byKey = new Map(keys.map((key, index) => [key, value[index]!]));
      onValueChange?.(order.map((key) => byKey.get(key)!));
    },
  });

  return (
    <SortableContext value={{ handle, keyboard, instructionsId }}>
      {usePart(
        handle,
        'root',
        {},
        {
          'aria-label': label,
          className,
          ...props,
          children: ({ order }: { order: string[] }) => (
            <>
              {arrange(children, order)}
              {instructions && (
                <span id={instructionsId} hidden>
                  {instructions}
                </span>
              )}
            </>
          ),
        },
        'div'
      )}
    </SortableContext>
  );
}

type SortableItemProps = Omit<PartProps<'div'>, 'className' | 'value'> & {
  value: string;
  /** Whether the whole item starts a drag. A touch starts it after a 250ms hold, so a swipe still scrolls. */
  asHandle?: boolean;
  disabled?: boolean;
  className?: string;
};

function SortableItem({
  value,
  asHandle = false,
  disabled = false,
  className,
  ...props
}: SortableItemProps) {
  const sortable = useSortable('SortableItem');

  return (
    <SortableItemContext value={value}>
      {usePart(
        reorderList,
        'item',
        { value, disabled },
        mergeProps(
          asHandle && !disabled ? dragProps(sortable, value, 'hold') : {},
          {
            'data-slot': 'sortable-item',
            className: cn(
              'data-drag-preview:cursor-grabbing data-drag-preview:shadow-md data-dragging:not-data-drag-preview:opacity-40',
              className
            ),
          },
          props
        ),
        'div'
      )}
    </SortableItemContext>
  );
}

/** A button inside a `SortableItem` that drags it, at once under a finger, and picks it up with Space or Enter. */
function SortableItemHandle({
  disabled,
  className,
  render,
  ...props
}: PartProps<'button'> & { className?: string }) {
  const sortable = useSortable('SortableItemHandle');
  const key = use(SortableItemContext);
  if (key === null)
    throw new Error('`SortableItemHandle` must be used within `SortableItem`');

  return renderElement(
    'button',
    mergeProps(
      disabled ? {} : dragProps(sortable, key, 'press'),
      {
        'data-slot': 'sortable-item-handle',
        type: 'button',
        disabled,
        className: cn(
          'cursor-grab touch-none select-none disabled:pointer-events-none disabled:opacity-50',
          className
        ),
      },
      props
    ),
    render
  );
}

export { Sortable, SortableItem, SortableItemHandle, type SortableProps };
