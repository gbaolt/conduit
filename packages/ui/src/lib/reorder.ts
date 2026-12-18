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
  onValueChange: (order: string[]) => void;
};

const sync = ({ value, items, disabled }: Options) => ({
  value,
  items,
  disabled,
});

export const reorderList = definePrimitive({
  name: 'reorder-list',
  options: {
    value: 'list',
    items: 'list',
    disabled: 'boolean',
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
    const reorder = createReorder(context, {
      slot: 'item',
      key: 'value',
      draft: 'moving',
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
    root: slot({ role: 'group' }),
    item: slot<{ value: string }>({
      props: { value: 'string' },
      bind: (el, part) => part.api.reorder.bind(el, part),
    }),
  }),
  agent: { actions: ['move'], items: (api) => api.items() },
});
