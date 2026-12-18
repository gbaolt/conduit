'use client';

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandList,
  CommandSeparator,
} from '@conduit/ui/components/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@conduit/ui/components/popover';
import { cn } from '@conduit/ui/lib/utils';
import { IconCheck, IconChevronDown, IconSearch } from '@tabler/icons-react';
import * as CommandPrimitive from '@ui-sdk/react/command';
import {
  mergeProps,
  renderElement,
  type RenderProp,
} from '@ui-sdk/react/primitive';
import * as React from 'react';

type FacetedSelectedValue<Multiple extends boolean> = Multiple extends true
  ? string[]
  : string;

interface FacetedOption {
  label: string;
  value: string;
}

const NO_ITEMS: FacetedOption[] = [];

interface FacetedStoreState {
  value: string | string[] | undefined;
  items: FacetedOption[];
  multiple: boolean;
  label: string | undefined;
  announcement: string;
}

interface FacetedController {
  isValueControlled: boolean;
  onValueChange?: (value: string | string[] | undefined) => void;
  setOpen: (open: boolean) => void;
}

interface FacetedStore {
  controller: FacetedController;
  setController: (controller: FacetedController) => void;
  subscribe: (callback: () => void) => () => void;
  getState: () => FacetedStoreState;
  notify: () => void;
  sync: (changes: Partial<FacetedStoreState>) => void;
  setOpen: (open: boolean) => void;
  selectItem: (value: string) => void;
  clear: () => void;
}

function getIsValueSelected(
  value: string | string[] | undefined,
  multiple: boolean,
  itemValue: string
) {
  if (multiple) return Array.isArray(value) && value.includes(itemValue);
  return value === itemValue;
}

const labelsCache = new WeakMap<FacetedOption[], Map<string, string>>();

function getLabels(items: FacetedOption[]) {
  let labels = labelsCache.get(items);
  if (!labels) {
    labels = new Map(items.map((item) => [item.value, item.label]));
    labelsCache.set(items, labels);
  }
  return labels;
}

function getSelectedValues(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

function getSelectedItems(
  values: string[],
  items: FacetedOption[]
): FacetedOption[] {
  const labels = getLabels(items);

  return values.map((value) => ({
    label: labels.get(value) ?? value,
    value,
  }));
}

function getIsFacetedSelectedValue<Multiple extends boolean>(
  value: string | string[] | undefined,
  multiple: Multiple
): value is FacetedSelectedValue<Multiple> | undefined {
  if (value === undefined) return true;
  return multiple ? Array.isArray(value) : typeof value === 'string';
}

function createFacetedStore(state: FacetedStoreState): FacetedStore {
  const listeners = new Set<() => void>();

  function commitValue(nextValue: string | string[] | undefined) {
    store.controller.onValueChange?.(nextValue);
    if (
      !store.controller.isValueControlled &&
      !Object.is(state.value, nextValue)
    ) {
      state.value = nextValue;
      store.notify();
    }
  }

  const store: FacetedStore = {
    controller: {
      isValueControlled: false,
      setOpen: () => {},
    },
    setController: (controller) => {
      store.controller = controller;
    },
    subscribe: (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    getState: () => state,
    notify: () => {
      for (const callback of listeners) {
        callback();
      }
    },
    sync: (changes) => {
      let hasChanged = false;
      for (const key of Object.keys(changes) as (keyof FacetedStoreState)[]) {
        if (Object.is(state[key], changes[key])) continue;
        Object.assign(state, { [key]: changes[key] });
        hasChanged = true;
      }
      if (hasChanged) store.notify();
    },
    setOpen: (open) => {
      state.announcement = '';
      store.controller.setOpen(open);
    },
    selectItem: (selectedValue) => {
      if (state.multiple) {
        const selected = Array.isArray(state.value) ? state.value : [];
        const isRemoving = selected.includes(selectedValue);
        commitValue(
          isRemoving
            ? selected.filter((item) => item !== selectedValue)
            : [...selected, selectedValue]
        );
        const itemLabel =
          getLabels(state.items).get(selectedValue) ?? selectedValue;
        state.announcement = `${itemLabel} ${isRemoving ? 'not selected' : 'selected'}`;
        store.notify();
        return;
      }

      commitValue(state.value === selectedValue ? undefined : selectedValue);
      store.setOpen(false);
    },
    clear: () => {
      commitValue(state.multiple ? [] : undefined);
    },
  };

  return store;
}

function useFacetedStoreSelector<T>(
  store: FacetedStore,
  selector: (state: FacetedStoreState) => T
): T {
  const getSnapshot = () => selector(store.getState());
  return React.useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

const FacetedStoreContext = React.createContext<FacetedStore | null>(null);

function useFacetedStore(name: string) {
  const store = React.useContext(FacetedStoreContext);
  if (!store) {
    throw new Error(`\`${name}\` must be used within \`Faceted\`.`);
  }
  return store;
}

interface FacetedProps<Multiple extends boolean = false> extends Omit<
  React.ComponentProps<typeof Popover>,
  'onOpenChange'
> {
  value?: FacetedSelectedValue<Multiple>;
  defaultValue?: FacetedSelectedValue<Multiple>;
  onValueChange?: (value: FacetedSelectedValue<Multiple> | undefined) => void;
  onOpenChange?: (open: boolean) => void;
  items?: FacetedOption[];
  multiple?: Multiple;
}

function Faceted<Multiple extends boolean = false>({
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  value,
  defaultValue,
  onValueChange,
  items = NO_ITEMS,
  multiple = false as Multiple,
  ...props
}: FacetedProps<Multiple>) {
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
  const open = openProp ?? internalOpen;

  const [store] = React.useState(() =>
    createFacetedStore({
      value: value ?? defaultValue,
      items,
      multiple,
      label: undefined,
      announcement: '',
    })
  );

  React.useLayoutEffect(() => {
    store.setController({
      isValueControlled: value !== undefined,
      onValueChange(nextValue) {
        if (!getIsFacetedSelectedValue(nextValue, multiple)) return;
        onValueChange?.(nextValue);
      },
      setOpen(nextOpen) {
        onOpenChange?.(nextOpen);
        if (openProp === undefined) setInternalOpen(nextOpen);
      },
    });
  });

  const wasValueControlledRef = React.useRef(value !== undefined);

  React.useLayoutEffect(() => {
    const isValueControlled = value !== undefined;
    store.sync(
      isValueControlled || wasValueControlledRef.current
        ? { value, items, multiple }
        : { items, multiple }
    );
    wasValueControlledRef.current = isValueControlled;
  }, [store, value, items, multiple]);

  return (
    <FacetedStoreContext.Provider value={store}>
      <Popover
        data-slot="faceted"
        open={open}
        onOpenChange={store.setOpen}
        {...props}
      />
    </FacetedStoreContext.Provider>
  );
}

function FacetedTrigger({
  className,
  ...props
}: React.ComponentProps<typeof PopoverTrigger>) {
  return (
    <PopoverTrigger
      data-slot="faceted-trigger"
      className={cn(
        'justify-between text-left has-[>[data-slot=faceted-value]]:transition-[color,background-color,border-color,box-shadow] has-[>[data-slot=faceted-value]>[data-slot=faceted-badge-list]]:pl-1',
        className
      )}
      {...props}
    />
  );
}

interface FacetedValueProps {
  placeholder?: React.ReactNode;
  children?: React.ReactNode | ((selected: FacetedOption[]) => React.ReactNode);
}

function FacetedValue({
  placeholder = 'Select options...',
  children,
}: FacetedValueProps) {
  const store = useFacetedStore('FacetedValue');
  const value = useFacetedStoreSelector(store, (state) => state.value);
  const items = useFacetedStoreSelector(store, (state) => state.items);
  const multiple = useFacetedStoreSelector(store, (state) => state.multiple);
  const values = getSelectedValues(value);

  if (typeof children === 'function') {
    return children(getSelectedItems(values, items));
  }
  if (children != null) return children;

  const selected =
    multiple && values.length > 2 ? [] : getSelectedItems(values, items);
  const [item] = selected;

  return (
    <span
      data-slot="faceted-value"
      className={cn(
        'flex w-full min-w-0 items-center gap-1',
        values.length === 0 && 'text-muted-foreground'
      )}
    >
      {multiple && values.length > 0 ? (
        <FacetedBadgeList className="min-w-0 flex-nowrap">
          {values.length > 2 ? (
            <FacetedBadge>
              <bdi>{values.length} selected</bdi>
            </FacetedBadge>
          ) : (
            selected.map((selectedItem) => (
              <FacetedBadge key={selectedItem.value}>
                <bdi className="truncate">{selectedItem.label}</bdi>
              </FacetedBadge>
            ))
          )}
        </FacetedBadgeList>
      ) : (
        <bdi className="truncate">{item ? item.label : placeholder}</bdi>
      )}
      <IconChevronDown className="text-muted-foreground ml-auto size-4 shrink-0" />
    </span>
  );
}

function FacetedBadgeList({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="faceted-badge-list"
      className={cn(
        'flex w-max max-w-full flex-wrap items-center gap-1',
        className
      )}
      {...props}
    />
  );
}

function FacetedBadge({
  className,
  render,
  ...props
}: React.ComponentProps<'span'> & { render?: RenderProp }) {
  return renderElement(
    'span',
    mergeProps(
      {
        'data-slot': 'faceted-badge',
        className: cn(
          'flex h-[calc(--spacing(5.25))] w-fit max-w-full min-w-0 items-center justify-center gap-1 rounded-sm bg-input/60 px-1.5 text-xs font-medium whitespace-nowrap text-foreground [&_svg]:pointer-events-none [&_svg]:size-3 [&_svg]:shrink-0',
          className
        ),
      },
      props
    ),
    render
  );
}

interface FacetedContentProps
  extends
    Omit<React.ComponentProps<typeof PopoverContent>, 'children'>,
    Pick<React.ComponentProps<typeof Command>, 'filter' | 'loop'> {
  children?: React.ReactNode;
}

function FacetedContent({
  className,
  children,
  filter,
  loop,
  ...props
}: FacetedContentProps) {
  const store = useFacetedStore('FacetedContent');
  const label = useFacetedStoreSelector(store, (state) => state.label);
  const announcement = useFacetedStoreSelector(
    store,
    (state) => state.announcement
  );

  return (
    <PopoverContent
      aria-label={label}
      data-slot="faceted-content"
      align="start"
      className={cn(
        'bg-popover/70 **:data-[slot$=-item]:focus:bg-foreground/10 **:data-[slot$=-item]:data-highlighted:bg-foreground/10 **:data-[slot$=-separator]:bg-foreground/5 **:data-[slot$=-trigger]:focus:bg-foreground/10 **:data-[slot$=-trigger]:aria-expanded:bg-foreground/10! **:data-[variant=destructive]:focus:bg-foreground/10! **:data-[variant=destructive]:text-accent-foreground! **:data-[variant=destructive]:**:text-accent-foreground! relative w-50 origin-(--transform-origin) p-0 before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:rounded-[inherit] before:backdrop-blur-2xl before:backdrop-saturate-150',
        className
      )}
      {...props}
    >
      <Command
        filter={filter}
        loop={loop}
        className="gap-0.5 bg-transparent p-0.5"
      >
        {children}
      </Command>
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </PopoverContent>
  );
}

interface FacetedInputProps extends React.ComponentProps<typeof CommandInput> {
  variant?: 'default' | 'line';
}

function FacetedInput({
  variant = 'default',
  className,
  ...props
}: FacetedInputProps) {
  const store = useFacetedStore('FacetedInput');
  const label = props['aria-label'] ?? props.placeholder;

  React.useLayoutEffect(() => {
    store.sync({ label });
    return () => store.sync({ label: undefined });
  }, [store, label]);

  if (variant === 'line') {
    return (
      <div
        data-slot="faceted-input-wrapper"
        data-variant="line"
        className="-mx-0.5 -mt-0.5 mb-0.5 flex h-9 items-center gap-2 border-b px-3.5"
      >
        <IconSearch className="text-muted-foreground size-4 shrink-0" />
        <CommandPrimitive.CommandInput
          data-slot="faceted-input"
          aria-label={label}
          className={cn(
            'placeholder:text-muted-foreground h-full w-full bg-transparent text-sm outline-hidden disabled:cursor-not-allowed disabled:opacity-50',
            className
          )}
          {...props}
        />
      </div>
    );
  }

  return (
    <CommandInput data-slot="faceted-input" className={className} {...props} />
  );
}

function FacetedList(props: React.ComponentProps<typeof CommandList>) {
  const store = useFacetedStore('FacetedList');
  const multiple = useFacetedStoreSelector(store, (state) => state.multiple);

  return (
    <CommandList
      data-slot="faceted-list"
      aria-multiselectable={multiple || undefined}
      {...props}
    />
  );
}

function FacetedEmpty({ ...props }: React.ComponentProps<typeof CommandEmpty>) {
  return <CommandEmpty data-slot="faceted-empty" {...props} />;
}

function FacetedGroup({ ...props }: React.ComponentProps<typeof CommandGroup>) {
  return <CommandGroup data-slot="faceted-group" {...props} />;
}

interface FacetedCommandItemProps extends Omit<
  React.ComponentProps<typeof CommandPrimitive.CommandItem>,
  'className'
> {
  className?: string;
  selected?: boolean;
}

function FacetedCommandItem({
  selected,
  className,
  ...props
}: FacetedCommandItemProps) {
  return (
    <CommandPrimitive.CommandItem
      // ui-sdk marks the highlighted item with aria-selected, so the chosen state is aria-checked.
      aria-checked={selected}
      className={cn(
        "group/command-item data-highlighted:bg-muted data-highlighted:text-foreground data-highlighted:*:[svg]:text-foreground relative flex cursor-default items-center gap-1.5 rounded-sm px-1.5 py-1 text-sm outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    />
  );
}

interface FacetedItemProps extends Omit<FacetedCommandItemProps, 'selected'> {
  value: string;
}

function FacetedItem({ value, onSelect, ...props }: FacetedItemProps) {
  const store = useFacetedStore('FacetedItem');
  const isSelected = useFacetedStoreSelector(store, (state) =>
    getIsValueSelected(state.value, state.multiple, value)
  );

  return (
    <FacetedCommandItem
      data-slot="faceted-item"
      data-checked={isSelected || undefined}
      selected={isSelected}
      value={value}
      onSelect={(event, details) => {
        if (onSelect) return onSelect(event, details);
        store.selectItem(value);
      }}
      {...props}
    />
  );
}

function FacetedItemIndicator({
  className,
  children,
  ...props
}: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="faceted-item-indicator"
      className={cn(
        'ml-auto grid place-items-center *:col-start-1 *:row-start-1',
        className
      )}
      {...props}
    >
      {children != null && (
        <span className="font-mono text-xs group-data-checked/command-item:invisible">
          <span className="sr-only">, </span>
          {children}
        </span>
      )}
      <IconCheck className="invisible group-data-checked/command-item:visible" />
    </span>
  );
}

function FacetedClear({
  className,
  children = 'Clear',
  onSelect,
  ...props
}: Omit<FacetedCommandItemProps, 'selected'>) {
  const store = useFacetedStore('FacetedClear');
  const hasSelection = useFacetedStoreSelector(
    store,
    (state) => getSelectedValues(state.value).length > 0
  );

  if (!hasSelection) return null;

  return (
    <>
      <FacetedSeparator />
      <FacetedGroup>
        <FacetedCommandItem
          data-slot="faceted-clear"
          className={cn('justify-center text-center', className)}
          onSelect={(event, details) => {
            onSelect?.(event, details);
            store.clear();
          }}
          {...props}
        >
          {children}
        </FacetedCommandItem>
      </FacetedGroup>
    </>
  );
}

function FacetedSeparator({
  ...props
}: React.ComponentProps<typeof CommandSeparator>) {
  return (
    <CommandSeparator
      data-slot="faceted-separator"
      aria-hidden="true"
      className="mx-0 my-0.5 w-full"
      {...props}
    />
  );
}

export {
  Faceted,
  FacetedBadge,
  FacetedBadgeList,
  FacetedClear,
  FacetedContent,
  FacetedEmpty,
  FacetedGroup,
  FacetedInput,
  FacetedItem,
  FacetedItemIndicator,
  FacetedList,
  FacetedSeparator,
  FacetedTrigger,
  FacetedValue,
};
