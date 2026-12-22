import {
  createChange,
  createTransfer,
  definePrimitive,
  type TransferDraft,
  type TransferLists,
  type TransferReason,
} from '@ui-sdk/core';

type Named = { value: string; label: string };

/** Why and where an item moved, as `onValueChange` hears it. */
export type TransferChange = {
  reason: TransferReason;
  key: string;
  from: string;
  to: string;
  index: number;
  cancel: () => void;
};

/** Where the moving item currently sits in the draft. */
export type TransferPlacement = {
  list: string;
  index: number;
  key: string;
};

type Options = {
  value: TransferLists;
  items: Named[];
  lists: Named[];
  /** Whether items may also reorder within their own list. */
  reorder?: boolean;
  accepts: (key: string, list: string) => boolean;
  onValueChange: (value: TransferLists, details: TransferChange) => void;
};

const sync = ({ value, items, lists, reorder = false, accepts }: Options) => ({
  value,
  items,
  lists,
  reorder,
  accepts,
});

export type TransferListsState = ReturnType<typeof sync> & {
  moving: TransferDraft | null;
  /** The list under a dragging pointer. A drag drops only there. */
  hovered: string | null;
};

const listOf = (lists: TransferLists, key: string) =>
  Object.keys(lists).find((list) => lists[list]!.includes(key));

/**
 * Lists whose items move from one to another. People drag an item onto a list; code and agents call
 * `move(key, list)`. Both go through `accepts`. Only a drop on the list under the pointer counts, so a drag let go
 * between lists changes nothing.
 */
export const transferLists = definePrimitive({
  name: 'transfer-lists',
  options: {
    value: 'value',
    items: 'list',
    lists: 'list',
    reorder: 'boolean',
    accepts: 'action',
    onValueChange: 'callback',
  },
  controlled: ['value'],
  state: (options: Options): TransferListsState => ({
    ...sync(options),
    moving: null,
    hovered: null,
  }),
  sync,
  api(context) {
    const change = createChange(context);
    const elements = new Map<string, HTMLElement>();
    const label = (named: Named[], key: string) =>
      named.find((one) => one.value === key)?.label;
    const transfer = createTransfer<TransferListsState>(context, {
      key: 'value',
      draft: 'moving',
      accepts: (key, list) => context.store.get().accepts(key, list),
      label: (key) => label(context.store.get().items, key),
      listLabel: (list) => label(context.store.get().lists, list),
      set: (value, { reason, event, key, from, to, index }) =>
        (reason !== 'drag' || context.store.get().hovered === to) &&
        change('value', value, { reason, event, key, from, to, index }),
    });

    let stopTracking = () => {};
    context.onDestroy(() => stopTracking());
    const track = (down: PointerEvent) => {
      stopTracking();
      const view = (down.target as Node).ownerDocument?.defaultView ?? window;
      let last = down;
      const hover = (event: PointerEvent) => {
        last = event;
        const under = view.document.elementsFromPoint(
          event.clientX,
          event.clientY
        );
        const hovered =
          [...elements].find(([, el]) =>
            under.some((node) => el.contains(node))
          )?.[0] ?? null;
        if (context.store.get().hovered !== hovered)
          context.store.set({ hovered });
      };
      const end = () => {
        stopTracking();
        // The drop reads the list under the pointer first.
        view.setTimeout(() => context.store.set({ hovered: null }));
      };
      // A drag held at an edge scrolls the lists under a pointer that does not move.
      const rehover = () => hover(last);
      view.addEventListener('pointermove', hover, true);
      view.addEventListener('scroll', rehover, true);
      view.addEventListener('pointerup', end, true);
      view.addEventListener('pointercancel', end, true);
      stopTracking = () => {
        view.removeEventListener('pointermove', hover, true);
        view.removeEventListener('scroll', rehover, true);
        view.removeEventListener('pointerup', end, true);
        view.removeEventListener('pointercancel', end, true);
        stopTracking = () => {};
      };
    };

    return {
      transfer,
      bindList(el: HTMLElement, list: string) {
        elements.set(list, el);
        const unbind = transfer.bindList(el, list);
        return () => {
          if (elements.get(list) === el) elements.delete(list);
          unbind();
        };
      },
      pointerdown(event: PointerEvent, key: string) {
        if (event.button !== 0 || event.defaultPrevented) return;
        track(event);
        transfer.pointerdown(event, key);
        // Canceling pointerdown suppresses compatibility mousedown so a drag never starts text selection.
        if (event.pointerType !== 'touch') event.preventDefault();
      },
      /** The list a dragging pointer would drop the item on, or null. */
      over(state: TransferListsState) {
        const { moving, hovered, reorder } = state;
        if (!moving?.pointer || !moving.keys.length || !hovered) return null;
        return (reorder || hovered !== moving.from) &&
          listOf(moving.lists, moving.key) === hovered
          ? hovered
          : null;
      },
      /** Where the moving item currently sits in the draft, or null when nothing is moving. */
      placement(state: TransferListsState): TransferPlacement | null {
        const { moving, hovered } = state;
        if (!moving || !moving.keys.length) return null;
        const list = listOf(moving.lists, moving.key);
        if (!list) return null;
        if (moving.pointer && hovered !== list) return null;
        const index = moving.lists[list]!.indexOf(moving.key);
        return index >= 0 ? { list, index, key: moving.key } : null;
      },
      // The bridge keeps only an item's value and label, so the label says where the item is and may go.
      items: () => {
        const { value, items, lists, accepts } = context.store.get();
        return items.map((item) => {
          const from = listOf(value, item.value);
          const targets = lists
            .filter(
              (list) => list.value !== from && accepts(item.value, list.value)
            )
            .map((list) => `${list.label} (${list.value})`);
          return {
            value: item.value,
            label: `${item.label}, in ${label(lists, from ?? '')}. Moves to: ${targets.join(', ') || 'nowhere'}.`,
          };
        });
      },
      move(key: string, list: string, index?: number) {
        const { value, lists, reorder, accepts } = context.store.get();
        const from = listOf(value, key);
        if (!from || !lists.some((one) => one.value === list))
          throw new Error('Choose an item and a list from the snapshot.');
        const targetIndex = index ?? value[list]?.length ?? 0;
        if (
          from === list &&
          (!reorder || value[from]?.indexOf(key) === targetIndex)
        )
          return;
        if (from !== list && !accepts(key, list))
          throw new Error(
            `${label(lists, list)} does not take ${label(context.store.get().items, key)}.`
          );
        if (!transfer.move(key, list, targetIndex))
          throw new Error('Cannot move that item.');
      },
    };
  },
  slots: (slot) => ({
    root: slot({ role: 'group' }),
  }),
  agent: { actions: ['move'], items: (api) => api.items() },
});
