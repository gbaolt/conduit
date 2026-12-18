import {
  createChange,
  createReorder,
  definePrimitive,
  type ReorderDraft,
} from '@ui-sdk/core';

type Options = {
  value: string[];
  items: { value: string; label: string }[];
  disabled: boolean;
  orientation: 'horizontal' | 'vertical';
  onValueChange: (order: string[]) => void;
};

const sync = ({ value, items, disabled, orientation }: Options) => ({
  value,
  items,
  disabled,
  orientation,
});

export const reorderList = definePrimitive({
  name: 'reorder-list',
  options: {
    value: 'list',
    items: 'list',
    disabled: 'boolean',
    orientation: 'string',
    onValueChange: 'callback',
  },
  controlled: ['value'],
  state: (options: Options) => ({
    ...sync(options),
    moving: null as ReorderDraft | null,
  }),
  sync,
  api(context) {
    const change = createChange(context);
    const reorder = createReorder<
      ReturnType<typeof sync> & { moving: ReorderDraft | null },
      { value: string; disabled?: boolean }
    >(context, {
      slot: 'item',
      key: 'value',
      draft: 'moving',
      // A copy follows the pointer above the page, so a list that clips or scrolls never cuts the item off.
      preview: true,
      orientation: () => context.store.get().orientation,
      disabled: ({ props }) =>
        context.store.get().disabled || props.disabled === true,
      label: (key) => {
        return context.store.get().items.find((item) => item.value === key)
          ?.label;
      },
      set: (order, details) => change('value', order, details),
    });
    return {
      reorder,
      items: () => context.store.get().items,
      move(key: string, index: number) {
        const { value, disabled } = context.store.get();
        if (
          disabled ||
          !value.includes(key) ||
          !Number.isInteger(index) ||
          index < 0 ||
          index >= value.length
        )
          throw new Error(
            'Choose a movable item and a valid zero-based position.'
          );
        if (value[index] !== key && !reorder.move(key, index))
          throw new Error('Cannot move that item.');
      },
    };
  },
  slots: (slot) => ({
    root: slot<object, { order: string[] }>({
      role: 'group',
      state: (state, { api }) => ({ order: api.reorder.order(state) }),
    }),
    item: slot<
      { value: string; disabled: boolean },
      { dragging: boolean; moving: boolean }
    >({
      props: { value: 'string', disabled: 'boolean' },
      attrs: (state, { key, api }) => ({
        'data-dragging': api.reorder.dragging(state, key) ? '' : undefined,
        'data-moving': api.reorder.moving(state, key) ? '' : undefined,
      }),
      state: (state, { key, api }) => ({
        dragging: api.reorder.dragging(state, key),
        moving: api.reorder.moving(state, key),
      }),
      bind: (el, part) => part.api.reorder.bind(el, part),
    }),
  }),
  agent: { actions: ['move'], items: (api) => api.items() },
});
