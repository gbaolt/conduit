'use client';

import { useControllableState } from '@radix-ui/react-use-controllable-state';
import * as React from 'react';

import {
  getIsEditableTarget,
  getIsTableShortcutTarget,
} from '@/lib/data-table-utils';

const FILTER_SHORTCUT_KEY = 'f';

interface CommandFilterMenuOpenOptions {
  open: boolean | undefined;
  defaultOpen: boolean;
  onOpenChange: ((open: boolean) => void) | undefined;
  triggerRef: React.Ref<HTMLButtonElement> | undefined;
  disabled: boolean | undefined;
}

export function useCommandFilterMenuOpen({
  open: openProp,
  defaultOpen,
  onOpenChange,
  triggerRef: triggerRefProp,
  disabled,
}: CommandFilterMenuOpenOptions) {
  const [open, setOpen] = useControllableState({
    prop: openProp,
    defaultProp: defaultOpen,
    onChange: onOpenChange,
    caller: 'DataTableCommandFilterMenu',
  });
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const composedTriggerRef = React.useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      const cleanup = setRef(triggerRefProp, node);
      return () => {
        triggerRef.current = null;
        if (cleanup) cleanup();
        else setRef(triggerRefProp, null);
      };
    },
    [triggerRefProp]
  );

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (disabled) return;
      if (
        !open &&
        !getIsTableShortcutTarget(triggerRef.current, event.target)
      ) {
        return;
      }
      if (getIsEditableTarget(event.target)) return;
      if (
        event.key.toLowerCase() !== FILTER_SHORTCUT_KEY ||
        !(event.ctrlKey || event.metaKey) ||
        !event.shiftKey
      ) {
        return;
      }

      event.preventDefault();
      setOpen(!open);
    }

    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, open, setOpen]);

  return { open, setOpen, triggerRef, composedTriggerRef };
}

function setRef<T>(ref: React.Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') return ref(value);
  if (ref) ref.current = value;
}
