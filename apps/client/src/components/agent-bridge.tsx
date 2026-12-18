'use client';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@conduit/ui/components/alert-dialog';
import { createAgent, registerTools } from '@ui-sdk/react/agent';
import { useEffect, useState, useSyncExternalStore } from 'react';

type Confirm = { text: string; answer: (approved: boolean) => void };

let pending: Confirm | null = null;
const listeners = new Set<() => void>();

function setPending(next: Confirm | null) {
  pending = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function askThePerson(text: string, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const onAbort = () => confirm.answer(false);
    const confirm: Confirm = {
      text,
      answer: (approved) => {
        signal.removeEventListener('abort', onAbort);
        if (pending === confirm) setPending(null);
        resolve(approved);
      },
    };
    signal.addEventListener('abort', onAbort, { once: true });
    setPending(confirm);
  });
}

export const agent = createAgent({
  allow: (step, { signal }) =>
    step.confirm ? askThePerson(step.confirm, signal) : true,
});

export function AgentBridge() {
  const confirm = useSyncExternalStore(
    subscribe,
    () => pending,
    () => null
  );
  // Keeps the last text on screen while the dialog animates closed.
  const [shown, setShown] = useState(confirm);
  if (confirm && confirm !== shown) setShown(confirm);

  // The bridge's own allow already asks the person, so WebMCP must not ask again.
  useEffect(() => registerTools(agent, { allow: () => true }), []);

  return (
    <AlertDialog
      open={confirm !== null}
      onOpenChange={(open) => !open && confirm?.answer(false)}
    >
      <AlertDialogContent data-agent-hidden>
        <AlertDialogHeader>
          <AlertDialogTitle>Let the assistant do this?</AlertDialogTitle>
          <AlertDialogDescription>{shown?.text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Don’t allow</AlertDialogCancel>
          <AlertDialogAction onClick={() => confirm?.answer(true)}>
            Allow
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
