'use client';

import { inputClassName } from '@conduit/ui/components/input';
import { cn } from '@conduit/ui/lib/utils';
import { TimeInput as Root } from '@ui-sdk/react/time-input';
import type { ComponentProps } from 'react';

export function TimeInput({
  className,
  ...props
}: ComponentProps<typeof Root>) {
  return (
    <Root
      className={cn(
        inputClassName,
        'focus-within:ring-ring/50 [&_[role=spinbutton]:focus]:bg-primary [&_[role=spinbutton]:focus]:text-primary-foreground flex items-center focus-within:ring-2',
        className
      )}
      {...props}
    />
  );
}
