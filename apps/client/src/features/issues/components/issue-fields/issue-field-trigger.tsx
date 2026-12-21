import { buttonVariants } from '@conduit/ui/components/button';
import { cn } from '@conduit/ui/lib/utils';
import { useState } from 'react';

/** The ghost trigger every issue field shares, using only the popup's own bridge registration. */
export const issueFieldTrigger = cn(
  buttonVariants({ variant: 'ghost' }),
  'w-full justify-start px-2.5 font-normal has-data-[icon=inline-end]:pe-2.5 has-data-[icon=inline-start]:ps-2.5'
);

/** A Select trigger styled to match `issueFieldTrigger`. */
export const issueSelectTriggerClass = cn(
  'hover:bg-muted w-full border-transparent bg-transparent px-2.5 shadow-none dark:bg-transparent'
);

/** Restores focus to a combobox trigger when its popup closes, unless dismissed outside. */
export function useComboboxTriggerFocus() {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);

  const onOpenChange = (open: boolean, details?: { reason?: string }) => {
    if (
      open ||
      details?.reason === 'outside-press' ||
      details?.reason === 'focus-out'
    )
      return;
    queueMicrotask(() => {
      if (trigger?.isConnected) trigger.focus();
    });
  };

  return { trigger, setTrigger, onOpenChange };
}
