'use client';

import { Button } from '@conduit/ui/components/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
} from '@conduit/ui/components/input-group';
import { ItemMarquee } from '@conduit/ui/components/item-marquee';
import { preventRepeatClickSelection } from '@conduit/ui/lib/prevent-repeat-click-selection';
import { cn } from '@conduit/ui/lib/utils';
import { IconCheck, IconChevronDown, IconX } from '@tabler/icons-react';
import * as ComboboxPrimitive from '@ui-sdk/react/combobox';
import * as React from 'react';

const Combobox = ComboboxPrimitive.Combobox;

const ComboboxValue = ComboboxPrimitive.ComboboxValue;

function ComboboxTrigger({
  className,
  children,
  onMouseDown,
  ...props
}: Omit<
  React.ComponentProps<typeof ComboboxPrimitive.ComboboxTrigger>,
  'children'
> & {
  children?: React.ReactNode;
}) {
  return (
    <ComboboxPrimitive.ComboboxTrigger
      onMouseDown={(event) => {
        preventRepeatClickSelection(event);
        onMouseDown?.(event);
      }}
      className={cn(
        "active:scale-none! [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      <IconChevronDown className="text-muted-foreground pointer-events-none size-4" />
    </ComboboxPrimitive.ComboboxTrigger>
  );
}

function ComboboxClear({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.ComboboxClear>) {
  return (
    <ComboboxPrimitive.ComboboxClear
      render={<InputGroupButton variant="ghost" size="icon-xs" />}
      className={cn(className)}
      {...props}
    >
      <IconX className="pointer-events-none" />
    </ComboboxPrimitive.ComboboxClear>
  );
}

function ComboboxInput({
  className,
  children,
  disabled = false,
  showTrigger = true,
  showClear = false,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.ComboboxInput> & {
  children?: React.ReactNode;
  showTrigger?: boolean;
  showClear?: boolean;
}) {
  return (
    <InputGroup className={cn('w-auto', className)}>
      <ComboboxPrimitive.ComboboxInput
        disabled={disabled}
        render={
          <input
            data-slot="input-group-control"
            className="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 h-8 w-full min-w-0 flex-1 rounded-none border-0 bg-transparent px-2.5 py-1 text-base shadow-none ring-0 transition-colors outline-none file:h-6 file:text-sm file:font-medium focus-visible:ring-0 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-transparent disabled:opacity-50 aria-invalid:ring-0 md:text-sm dark:bg-transparent dark:disabled:bg-transparent"
          />
        }
        {...props}
      />
      <InputGroupAddon align="inline-end">
        {showTrigger && (
          <ComboboxPrimitive.ComboboxTrigger
            render={<InputGroupButton size="icon-xs" variant="ghost" />}
            className="group-has-data-[slot=combobox-clear]/input-group:hidden data-pressed:bg-transparent [&_svg:not([class*='size-'])]:size-4"
            disabled={disabled}
          >
            <IconChevronDown className="text-muted-foreground pointer-events-none size-4" />
          </ComboboxPrimitive.ComboboxTrigger>
        )}
        {showClear && <ComboboxClear disabled={disabled} />}
      </InputGroupAddon>
      {children}
    </InputGroup>
  );
}

function ComboboxContent({
  className,
  side = 'bottom',
  sideOffset = 6,
  align = 'start',
  alignOffset = 0,
  anchor,
  ...props
}: Omit<
  React.ComponentProps<typeof ComboboxPrimitive.ComboboxContent>,
  'anchor'
> & {
  anchor?:
    | React.ComponentProps<typeof ComboboxPrimitive.ComboboxContent>['anchor']
    | React.RefObject<HTMLElement | null>;
}) {
  return (
    <ComboboxPrimitive.ComboboxContent
      side={side}
      sideOffset={sideOffset}
      align={align}
      alignOffset={alignOffset}
      anchor={
        typeof anchor === 'object' && anchor !== null && 'current' in anchor
          ? anchor.current
          : anchor
      }
      data-chips={!!anchor}
      className={cn(
        'group/combobox-content text-popover-foreground ring-foreground/10 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 *:data-[slot=input-group]:border-input/30 *:data-[slot=input-group]:bg-input/30 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 bg-popover/70 **:data-[slot$=-item]:focus:bg-foreground/10 **:data-[slot$=-item]:data-highlighted:bg-foreground/10 **:data-[slot$=-separator]:bg-foreground/5 **:data-[slot$=-trigger]:focus:bg-foreground/10 **:data-[slot$=-trigger]:aria-expanded:bg-foreground/10! **:data-[variant=destructive]:focus:bg-foreground/10! **:data-[variant=destructive]:text-accent-foreground! **:data-[variant=destructive]:**:text-accent-foreground! relative max-h-(--available-height) w-(--anchor-width) max-w-(--available-width) min-w-[calc(var(--anchor-width)+--spacing(7))] origin-(--transform-origin) overflow-hidden rounded-lg shadow-md ring-1 transition-none duration-100 before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:rounded-[inherit] before:backdrop-blur-2xl before:backdrop-saturate-150 data-[chips=true]:min-w-(--anchor-width) *:data-[slot=input-group]:m-1 *:data-[slot=input-group]:mb-0 *:data-[slot=input-group]:h-8 *:data-[slot=input-group]:shadow-none',
        className
      )}
      {...props}
    />
  );
}

function ComboboxList({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.ComboboxList>) {
  return (
    <ComboboxPrimitive.ComboboxList
      className={cn(
        'no-scrollbar max-h-[min(calc(--spacing(72)---spacing(9)),calc(var(--available-height)---spacing(9)))] scroll-py-1 overflow-y-auto overscroll-contain p-1 [--available-height:inherit] data-empty:p-0',
        className
      )}
      {...props}
    />
  );
}

/**
 * The entries of `items` that the list shows, in the list's order. `visible` is the list's `state.items`,
 * whose values are the same references the caller passed in `items`.
 */
function comboboxVisibleItems<T>(
  visible: ComboboxPrimitive.ListData<unknown>,
  items: readonly T[]
): T[] {
  const byValue = new Map<unknown, T>(items.map((item) => [item, item]));
  const shown: T[] = [];
  const collect = (
    entries:
      | ComboboxPrimitive.ListData<unknown>
      | ComboboxPrimitive.ListGroup<unknown>['items']
  ) => {
    for (const entry of entries) {
      if (typeof entry === 'string') {
        const item = byValue.get(entry);
        if (item !== undefined) shown.push(item);
      } else if ('items' in entry) {
        collect(entry.items);
      } else if ('value' in entry) {
        const item = byValue.get(entry.value);
        if (item !== undefined) shown.push(item);
      }
    }
  };
  collect(visible);
  return shown;
}

function ComboboxItem({
  className,
  children,
  ...props
}: Omit<
  React.ComponentProps<typeof ComboboxPrimitive.ComboboxItem>,
  'children'
> & {
  children?: React.ReactNode;
}) {
  return (
    <ComboboxPrimitive.ComboboxItem
      className={cn(
        "data-highlighted:bg-accent data-highlighted:text-accent-foreground not-data-[variant=destructive]:data-highlighted:**:text-accent-foreground relative flex w-full cursor-default items-center gap-2 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      <ItemMarquee>{children}</ItemMarquee>
      <ComboboxPrimitive.ComboboxItemIndicator className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
        <IconCheck className="pointer-events-none" />
      </ComboboxPrimitive.ComboboxItemIndicator>
    </ComboboxPrimitive.ComboboxItem>
  );
}

function ComboboxGroup({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.ComboboxGroup>) {
  return (
    <ComboboxPrimitive.ComboboxGroup className={cn(className)} {...props} />
  );
}

function ComboboxLabel({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.ComboboxGroupLabel>) {
  return (
    <ComboboxPrimitive.ComboboxGroupLabel
      className={cn('text-muted-foreground px-2 py-1.5 text-xs', className)}
      {...props}
    />
  );
}

function ComboboxEmpty({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.ComboboxEmpty>) {
  return (
    <ComboboxPrimitive.ComboboxEmpty
      className={cn(
        'text-muted-foreground hidden w-full justify-center py-2 text-center text-sm data-empty:flex',
        className
      )}
      {...props}
    />
  );
}

function ComboboxSeparator({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.ComboboxSeparator>) {
  return (
    <ComboboxPrimitive.ComboboxSeparator
      className={cn('bg-border -mx-1 my-1 h-px', className)}
      {...props}
    />
  );
}

function ComboboxChips({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.ComboboxChips>) {
  return (
    <ComboboxPrimitive.ComboboxChips
      className={cn(
        'border-input focus-within:border-ring focus-within:ring-ring/50 has-aria-invalid:border-destructive has-aria-invalid:ring-destructive/20 dark:bg-input/30 dark:has-aria-invalid:border-destructive/50 dark:has-aria-invalid:ring-destructive/40 flex min-h-8 flex-wrap items-center gap-1 rounded-lg border bg-transparent bg-clip-padding px-2.5 py-1 text-sm transition-colors focus-within:ring-3 has-aria-invalid:ring-3 has-data-[slot=combobox-chip]:px-1',
        className
      )}
      {...props}
    />
  );
}

function ComboboxChip({
  className,
  children,
  showRemove = true,
  ...props
}: Omit<
  React.ComponentProps<typeof ComboboxPrimitive.ComboboxChip>,
  'children'
> & {
  children?: React.ReactNode;
} & {
  showRemove?: boolean;
}) {
  return (
    <ComboboxPrimitive.ComboboxChip
      className={cn(
        'bg-primary/30 text-foreground flex h-[calc(--spacing(5.25))] w-fit items-center justify-center gap-1 rounded-sm px-1.5 text-xs font-medium whitespace-nowrap has-disabled:pointer-events-none has-disabled:cursor-not-allowed has-disabled:opacity-50 has-data-[slot=button]:pr-0 has-data-[slot=combobox-chip-remove]:pr-0',
        className
      )}
      {...props}
    >
      {children}
      {showRemove && (
        <ComboboxPrimitive.ComboboxChipRemove
          render={<Button variant="ghost" size="icon-xs" />}
          className="hover:bg-primary/50 hover:text-primary-foreground -ml-0.5 size-6 rounded-sm opacity-50 hover:opacity-100"
          aria-label="Remove"
        >
          <IconX className="pointer-events-none" />
        </ComboboxPrimitive.ComboboxChipRemove>
      )}
    </ComboboxPrimitive.ComboboxChip>
  );
}

function ComboboxChipsInput({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.ComboboxInput>) {
  return (
    <ComboboxPrimitive.ComboboxInput
      className={cn('min-w-16 flex-1 outline-none', className)}
      {...props}
    />
  );
}

function useComboboxAnchor() {
  return React.useRef<HTMLDivElement | null>(null);
}

export {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
  ComboboxValue,
  comboboxVisibleItems,
  useComboboxAnchor,
};
