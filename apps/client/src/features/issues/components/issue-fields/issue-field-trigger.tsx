import { buttonVariants } from '@conduit/ui/components/button';
import { cn } from '@conduit/ui/lib/utils';

/** The ghost trigger every issue field shares, using only the popup's own bridge registration. */
export const issueFieldTrigger = cn(
  buttonVariants({ variant: 'ghost' }),
  'w-full justify-start font-normal'
);

/** A Select trigger styled to match `issueFieldTrigger`. */
export const issueSelectTriggerClass = cn(
  'hover:bg-muted w-full border-transparent bg-transparent shadow-none dark:bg-transparent'
);
