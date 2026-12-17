import { cn } from '@conduit/ui/lib/utils';
import {
  Avatar as AvatarRoot,
  AvatarFallback as AvatarFallbackPrimitive,
  AvatarImage as AvatarImagePrimitive,
} from '@ui-sdk/react/avatar';
import * as React from 'react';

function Avatar({
  className,
  size = 'default',
  ...props
}: React.ComponentProps<typeof AvatarRoot> & {
  size?: 'default' | 'sm' | 'lg';
}) {
  return (
    <AvatarRoot
      data-size={size}
      className={cn(
        'relative flex size-8 shrink-0 overflow-hidden rounded-full select-none',
        className
      )}
      {...props}
    />
  );
}

function AvatarImage({
  className,
  ...props
}: React.ComponentProps<typeof AvatarImagePrimitive>) {
  return (
    <AvatarImagePrimitive
      className={cn('aspect-square size-full object-cover', className)}
      {...props}
    />
  );
}

function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof AvatarFallbackPrimitive>) {
  return (
    <AvatarFallbackPrimitive
      className={cn(
        'bg-muted text-muted-foreground flex size-full items-center justify-center rounded-full text-sm font-medium',
        className
      )}
      {...props}
    />
  );
}

export { Avatar, AvatarFallback, AvatarImage };
