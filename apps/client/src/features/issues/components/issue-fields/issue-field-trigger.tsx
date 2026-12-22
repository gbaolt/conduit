import { buttonVariants } from '@conduit/ui/components/button';
import { cn } from '@conduit/ui/lib/utils';
import { useState } from 'react';

/** `field` fills its form row. `chip` is a compact bordered control sized to its value. */
export type IssueFieldVariant = 'field' | 'chip';

// The hit area reaches 44px on touch, and the trailing chevron is hidden.
const chip =
  'border-border hover:bg-muted aria-expanded:bg-muted dark:hover:bg-muted relative w-auto min-w-0 gap-1.5 rounded-md bg-transparent px-2 text-[0.8rem] font-normal shadow-none has-data-[icon=inline-end]:pe-2 has-data-[icon=inline-start]:ps-2 dark:bg-transparent pointer-coarse:after:absolute pointer-coarse:after:-inset-y-1.25 pointer-coarse:after:inset-x-0 [&>svg:last-child]:hidden';

/** A chip that shrinks for a long value, and wraps once less than its basis is left on the line. */
const shrinkingChip = 'max-w-fit shrink grow basis-24';

const triggers: Record<IssueFieldVariant, string> = {
  field: cn(
    buttonVariants({ variant: 'ghost' }),
    'w-full justify-start px-2.5 font-normal has-data-[icon=inline-end]:pe-2.5 has-data-[icon=inline-start]:ps-2.5'
  ),
  chip: cn(
    buttonVariants({ variant: 'ghost' }),
    'h-7 justify-start pointer-coarse:h-9',
    chip,
    shrinkingChip
  ),
};

const selectTriggers: Record<IssueFieldVariant, string> = {
  field:
    'hover:bg-muted w-full border-transparent bg-transparent px-2.5 shadow-none dark:bg-transparent',
  chip: cn(
    'data-[size=default]:h-7 pointer-coarse:data-[size=default]:h-9',
    chip
  ),
};

/** The trigger every button-based issue field shares. An unset field reads muted. */
export const issueFieldTrigger = (variant: IssueFieldVariant, unset = false) =>
  cn(triggers[variant], variant === 'chip' && unset && 'text-muted-foreground');

/** A Select trigger styled to match `issueFieldTrigger`. */
export const issueSelectTrigger = (variant: IssueFieldVariant, unset = false) =>
  cn(
    selectTriggers[variant],
    variant === 'chip' && unset && 'text-muted-foreground'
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
