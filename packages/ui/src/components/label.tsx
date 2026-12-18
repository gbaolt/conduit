'use client';

import { cn } from '@conduit/ui/lib/utils';
import { Label as LabelPrimitive } from '@ui-sdk/react/label';
import * as React from 'react';

const labelClassName =
  'flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50';

function Label({
  className,
  ...props
}: Omit<React.ComponentProps<typeof LabelPrimitive>, 'className'> & {
  className?: string;
}) {
  return (
    <LabelPrimitive className={cn(labelClassName, className)} {...props} />
  );
}

export { Label, labelClassName };
