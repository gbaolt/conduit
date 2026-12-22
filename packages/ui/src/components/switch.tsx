'use client';

import { cn } from '@conduit/ui/lib/utils';
import { Switch as SwitchPrimitive, SwitchThumb } from '@ui-sdk/react/switch';
import * as React from 'react';

function Switch({
  className,
  size = 'default',
  ...props
}: React.ComponentProps<typeof SwitchPrimitive> & {
  size?: 'sm' | 'default';
}) {
  return (
    <SwitchPrimitive
      data-size={size}
      className={cn(
        'peer group/switch focus-visible:ring-ring/50 data-checked:bg-primary data-unchecked:bg-input inline-flex h-5 w-9 shrink-0 items-center rounded-sm p-0.5 transition-colors outline-none focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-50 data-[size=sm]:h-4 data-[size=sm]:w-7',
        className
      )}
      {...props}
    >
      <SwitchThumb className="bg-background dark:data-checked:bg-primary-foreground dark:data-unchecked:bg-foreground pointer-events-none block rounded-[5px] ring-0 transition-transform group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 data-checked:translate-x-full data-unchecked:translate-x-0" />
    </SwitchPrimitive>
  );
}

export { Switch };
