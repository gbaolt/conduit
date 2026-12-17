'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@conduit/ui/components/dialog';
import {
  InputGroup,
  InputGroupAddon,
} from '@conduit/ui/components/input-group';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
} from '@conduit/ui/components/popover';
import { cn } from '@conduit/ui/lib/utils';
import { IconCheck, IconSearch } from '@tabler/icons-react';
import * as CommandPrimitive from '@ui-sdk/react/command';
import * as React from 'react';

function Command({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Command>) {
  return (
    <CommandPrimitive.Command
      className={cn(
        'bg-popover text-popover-foreground flex size-full flex-col overflow-hidden p-1.5',
        className
      )}
      {...props}
    />
  );
}

function CommandDialog({
  title = 'Command Palette',
  description = 'Search for a command to run...',
  children,
  className,
  showCloseButton = false,
  ...props
}: Omit<React.ComponentProps<typeof Dialog>, 'children'> & {
  title?: string;
  description?: string;
  className?: string;
  showCloseButton?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Dialog {...props}>
      <DialogContent
        className={cn(
          'bg-popover top-1/3 max-w-[95vw] -translate-y-1/3 overflow-hidden rounded-lg! p-0 max-sm:top-16 max-sm:translate-y-0 sm:max-w-lg',
          '*:data-[slot=command]:bg-accent/50 dark:*:data-[slot=command]:bg-popover',
          '**:data-[slot=command-input]:h-10 **:data-[slot=command-input-wrapper]:-mb-1 **:data-[slot=command-input-wrapper]:h-12 [&_[data-slot=command-input-wrapper]_svg]:size-5',
          '**:data-[slot=command-group]:px-2',
          '**:data-[slot=command-group-label]:text-muted-foreground **:data-[slot=command-group-label]:px-2 **:data-[slot=command-group-label]:font-medium',
          '**:data-[slot=command-item]:px-2 **:data-[slot=command-item]:py-2 [&_[data-slot=command-item]_svg]:size-5',
          className
        )}
        showOverlay={false}
        showCloseButton={showCloseButton}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** The palette laid over `anchor`, its input exactly where the anchor sits, so a search bar seems to open into it. */
function CommandPopover({
  title,
  description,
  anchor,
  children,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Popover>, 'children' | 'modal'> & {
  title: string;
  description: string;
  /** A CSS selector for the element the palette covers. */
  anchor: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Popover modal {...props}>
      <PopoverContent
        anchor={{
          // A zero-height anchor on the element's top edge, so the palette opens over it instead of below it.
          getBoundingClientRect: () => {
            const rect = document
              .querySelector(anchor)
              ?.getBoundingClientRect();
            return new DOMRect(rect?.x, rect?.y, rect?.width, 0);
          },
        }}
        align="start"
        // The popup's 4px padding hangs outside the anchor on every side.
        sideOffset={-4}
        alignOffset={-4}
        collisionPadding={4}
        className={cn(
          // Fade only, so the input appears in place over the search bar instead of growing out of it.
          'data-open:zoom-in-100! data-closed:zoom-out-100! data-[side=bottom]:slide-in-from-top-0! w-[calc(var(--anchor-width)+0.5rem)] max-w-[calc(100vw-0.5rem)] gap-0 overflow-hidden p-0',
          '*:data-[slot=command]:bg-accent/50 dark:*:data-[slot=command]:bg-popover',
          // One 4px gutter: the input wrapper adds none, so the input lands on the anchor.
          '*:data-[slot=command]:gap-1 **:data-[slot=command-input-wrapper]:p-0',
          '**:data-[slot=command-group]:px-2',
          '**:data-[slot=command-group-label]:text-muted-foreground **:data-[slot=command-group-label]:px-2 **:data-[slot=command-group-label]:font-medium',
          '**:data-[slot=command-item]:px-2 **:data-[slot=command-item]:py-2 [&_[data-slot=command-item]_svg]:size-5',
          className
        )}
      >
        <PopoverTitle className="sr-only">{title}</PopoverTitle>
        <PopoverDescription className="sr-only">
          {description}
        </PopoverDescription>
        {children}
      </PopoverContent>
    </Popover>
  );
}

function CommandInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandInput>) {
  return (
    <div data-slot="command-input-wrapper" className="p-1 pb-0">
      <InputGroup className="border-input/30 bg-input/30 h-8! shadow-none! *:data-[slot=input-group-addon]:pl-2!">
        <CommandPrimitive.CommandInput
          aria-label={props.placeholder || 'Search'}
          className={cn(
            'w-full text-sm outline-hidden disabled:cursor-not-allowed disabled:opacity-50',
            className
          )}
          {...props}
        />
        <InputGroupAddon>
          <IconSearch className="size-4 shrink-0 opacity-50" />
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}

function CommandList({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandList>) {
  return (
    <CommandPrimitive.CommandList
      className={cn(
        'no-scrollbar max-h-72 scroll-py-1 overflow-x-hidden overflow-y-auto outline-none',
        className
      )}
      {...props}
    />
  );
}

function CommandEmpty({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandEmpty>) {
  return (
    <CommandPrimitive.CommandEmpty
      className={cn('py-6 text-center text-sm not-data-empty:py-0', className)}
      {...props}
    />
  );
}

function CommandGroup({
  className,
  heading,
  children,
  ...props
}: Omit<
  React.ComponentProps<typeof CommandPrimitive.CommandGroup>,
  'children'
> & {
  children?: React.ReactNode;
} & {
  heading?: React.ReactNode;
}) {
  return (
    <CommandPrimitive.CommandGroup
      className={cn(
        'text-foreground **:data-[slot=command-group-label]:text-muted-foreground overflow-hidden p-1 **:data-[slot=command-group-label]:px-2 **:data-[slot=command-group-label]:py-1.5 **:data-[slot=command-group-label]:text-xs **:data-[slot=command-group-label]:font-medium',
        className
      )}
      {...props}
    >
      {heading && (
        <CommandPrimitive.CommandGroupLabel>
          {heading}
        </CommandPrimitive.CommandGroupLabel>
      )}
      {children}
    </CommandPrimitive.CommandGroup>
  );
}

function CommandSeparator({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandSeparator>) {
  return (
    <CommandPrimitive.CommandSeparator
      className={cn('bg-border -mx-1 h-px', className)}
      {...props}
    />
  );
}

function CommandItem({
  className,
  children,
  ...props
}: Omit<
  React.ComponentProps<typeof CommandPrimitive.CommandItem>,
  'children'
> & {
  children?: React.ReactNode;
}) {
  return (
    <CommandPrimitive.CommandItem
      className={cn(
        "group/command-item data-highlighted:bg-muted data-highlighted:text-foreground data-selected:bg-muted data-selected:text-foreground data-highlighted:*:[svg]:text-foreground data-selected:*:[svg]:text-foreground relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none in-data-[slot=dialog-content]:rounded-md! data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      <IconCheck className="ml-auto opacity-0 group-has-data-[slot=command-shortcut]/command-item:hidden group-data-[checked=true]/command-item:opacity-100" />
    </CommandPrimitive.CommandItem>
  );
}

function CommandShortcut({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandShortcut>) {
  return (
    <CommandPrimitive.CommandShortcut
      className={cn(
        'text-muted-foreground group-data-highlighted/command-item:text-foreground group-data-selected/command-item:text-foreground ml-auto text-xs tracking-widest',
        className
      )}
      {...props}
    />
  );
}

export {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPopover,
  CommandSeparator,
  CommandShortcut,
};
