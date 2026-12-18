'use client';

import { inputClassName } from '@conduit/ui/components/input';
import { cn } from '@conduit/ui/lib/utils';
import { NumberInputControl as Control } from '@ui-sdk/react/number-input';
import type { ComponentProps } from 'react';

export {
  NumberInput,
  NumberInputDecrement,
  NumberInputIncrement,
} from '@ui-sdk/react/number-input';

export function NumberInputControl({
  className,
  ...props
}: ComponentProps<typeof Control>) {
  return (
    <Control
      role="spinbutton"
      render={(props, state) => (
        <input {...props} aria-valuenow={state.value ?? undefined} />
      )}
      className={cn(inputClassName, className)}
      {...props}
    />
  );
}
