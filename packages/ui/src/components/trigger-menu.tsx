'use client';

import { cn } from '@conduit/ui/lib/utils';
import * as TriggerMenuPrimitive from '@ui-sdk/react/trigger-menu';
import type * as React from 'react';

type PartProps<T extends React.ElementType> = Omit<
  React.ComponentProps<T>,
  'className'
> & { className?: string };

const TriggerMenu = TriggerMenuPrimitive.TriggerMenu;

const TriggerMenuInput = TriggerMenuPrimitive.TriggerMenuInput;

function TriggerMenuContent({
  className,
  sideOffset = 6,
  collisionPadding = 8,
  ...props
}: PartProps<typeof TriggerMenuPrimitive.TriggerMenuContent>) {
  return (
    <TriggerMenuPrimitive.TriggerMenuContent
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      className={cn(
        'bg-popover text-popover-foreground ring-foreground/10 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 flex max-h-[min(--spacing(72),var(--available-height))] w-72 max-w-[calc(100vw-1rem)] origin-(--transform-origin) flex-col overflow-hidden rounded-md shadow-md ring-1 duration-100',
        className
      )}
      {...props}
    />
  );
}

function TriggerMenuList({
  className,
  ...props
}: PartProps<typeof TriggerMenuPrimitive.TriggerMenuList>) {
  return (
    <TriggerMenuPrimitive.TriggerMenuList
      className={cn(
        'min-h-0 scroll-py-1 overflow-y-auto overscroll-contain p-1 aria-busy:opacity-60',
        className
      )}
      {...props}
    />
  );
}

function TriggerMenuItem({
  className,
  ...props
}: PartProps<typeof TriggerMenuPrimitive.TriggerMenuItem>) {
  return (
    <TriggerMenuPrimitive.TriggerMenuItem
      className={cn(
        'data-highlighted:bg-muted flex cursor-default items-center gap-2.5 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-disabled:opacity-50',
        className
      )}
      {...props}
    />
  );
}

function TriggerMenuItemIcon({
  className,
  ...props
}: PartProps<typeof TriggerMenuPrimitive.TriggerMenuItemIcon>) {
  return (
    <TriggerMenuPrimitive.TriggerMenuItemIcon
      className={cn(
        'bg-muted text-muted-foreground flex size-6 shrink-0 items-center justify-center rounded-full data-mirror:rtl:-scale-x-100 [&_svg:not([class*=size-])]:size-3.5',
        className
      )}
      {...props}
    />
  );
}

function TriggerMenuItemLabel({
  className,
  ...props
}: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="trigger-menu-item-label"
      className={cn('min-w-0 truncate font-medium', className)}
      {...props}
    />
  );
}

function TriggerMenuEmpty({
  className,
  ...props
}: PartProps<typeof TriggerMenuPrimitive.TriggerMenuEmpty>) {
  return (
    <TriggerMenuPrimitive.TriggerMenuEmpty
      className={cn(
        'text-muted-foreground px-2 py-3 text-center text-sm',
        className
      )}
      {...props}
    />
  );
}

function TriggerMenuStatus({
  className,
  ...props
}: PartProps<typeof TriggerMenuPrimitive.TriggerMenuStatus>) {
  return (
    <TriggerMenuPrimitive.TriggerMenuStatus
      className={cn('sr-only', className)}
      {...props}
    />
  );
}

/** The highlighted item's full detail, under the list. Its height stays fixed as the highlight moves. */
function TriggerMenuFooter({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="trigger-menu-footer"
      className={cn(
        'bg-muted/50 flex h-12 shrink-0 flex-col justify-center px-2 py-1.5 text-xs',
        className
      )}
      {...props}
    />
  );
}

function TriggerMenuFooterTitle({
  className,
  ...props
}: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="trigger-menu-footer-title"
      className={cn('truncate font-medium', className)}
      {...props}
    />
  );
}

function TriggerMenuFooterDescription({
  className,
  ...props
}: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="trigger-menu-footer-description"
      className={cn('text-muted-foreground truncate', className)}
      {...props}
    />
  );
}

export {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuFooter,
  TriggerMenuFooterDescription,
  TriggerMenuFooterTitle,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuItemIcon,
  TriggerMenuItemLabel,
  TriggerMenuList,
  TriggerMenuStatus,
};

export type {
  TriggerDefinition,
  TriggerMenuDataItem,
  ListFilter as TriggerMenuFilter,
} from '@ui-sdk/react/trigger-menu';
