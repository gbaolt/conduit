import { Button } from '@conduit/ui/components/button';
import { cn } from '@conduit/ui/lib/utils';

/** The ghost trigger every issue field shares, rendered by a popup trigger through its `render` prop. */
export const issueFieldTrigger = (
  <Button variant="ghost" className="w-full justify-start font-normal" />
);

/** A Select trigger styled to match `issueFieldTrigger`. */
export const issueSelectTriggerClass = cn(
  'hover:bg-muted w-full border-transparent bg-transparent shadow-none dark:bg-transparent'
);
