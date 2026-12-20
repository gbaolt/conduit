import { buttonVariants } from '@conduit/ui/components/button';
import { cn } from '@conduit/ui/lib/utils';
import { useRef, useState } from 'react';

/** The ghost trigger every issue field shares, using only the popup's own bridge registration. */
export const issueFieldTrigger = cn(
  buttonVariants({ variant: 'ghost' }),
  'w-full justify-start font-normal'
);

/** A Select trigger styled to match `issueFieldTrigger`. */
export const issueSelectTriggerClass = cn(
  'hover:bg-muted w-full border-transparent bg-transparent shadow-none dark:bg-transparent'
);

/**
 * Restores focus to a combobox trigger when its popup closes, unless focus moved to another control.
 * Handles native Popover focus restoration back to a previously focused sibling on Escape or selection.
 */
export function useComboboxTriggerFocus() {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const openRef = useRef(false);
  const beforeOpenRef = useRef<Element | null>(null);
  const closeReasonRef = useRef<string | undefined>(undefined);

  const onOpenChange = (open: boolean, details?: { reason?: string }) => {
    openRef.current = open;
    if (open) {
      beforeOpenRef.current = trigger?.ownerDocument.activeElement ?? null;
      closeReasonRef.current = undefined;
    } else {
      closeReasonRef.current = details?.reason;
    }
  };

  const onOpenChangeComplete = (open: boolean) => {
    if (open || !trigger) return;
    const beforeOpen = beforeOpenRef.current;
    const reason = closeReasonRef.current;
    beforeOpenRef.current = null;
    closeReasonRef.current = undefined;
    queueMicrotask(() => {
      if (openRef.current || !trigger.isConnected) return;
      const doc = trigger.ownerDocument;
      const active = doc.activeElement;
      if (active === trigger) return;
      const dismissedOutside =
        reason === 'outside-press' || reason === 'focus-out';
      const revertedToPrevious =
        !dismissedOutside &&
        active !== null &&
        active === beforeOpen &&
        active.getAttribute('aria-expanded') !== 'true';
      if (
        !active ||
        active === doc.body ||
        active === doc.documentElement ||
        (content?.contains(active) ?? false) ||
        active.contains(trigger) ||
        revertedToPrevious
      ) {
        trigger.focus();
      }
    });
  };

  return {
    trigger,
    setTrigger,
    setContent,
    onOpenChange,
    onOpenChangeComplete,
  };
}
