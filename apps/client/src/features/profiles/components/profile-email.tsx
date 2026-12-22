'use client';

import { Button } from '@conduit/ui/components/button';
import { IconMail } from '@tabler/icons-react';

import { useCopy } from '@/hooks/use-copy';

const LABELS = { idle: 'Copy', done: 'Copied', error: 'Copy failed' } as const;

export function ProfileEmail({ email }: { email: string }) {
  const { state, copy } = useCopy();

  return (
    <div className="flex items-center gap-2.5 px-4 pt-5 text-sm">
      <IconMail className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <a
        href={`mailto:${email}`}
        className="text-link min-w-0 flex-1 truncate hover:underline"
      >
        {email}
      </a>
      <Button
        variant="ghost"
        size="xs"
        aria-label={state === 'idle' ? 'Copy email address' : LABELS[state]}
        className="text-muted-foreground -me-2 pointer-coarse:h-11"
        onClick={() => void copy(email)}
      >
        {LABELS[state]}
      </Button>
      <span className="sr-only" aria-live="polite">
        {state === 'idle' ? '' : LABELS[state]}
      </span>
    </div>
  );
}
