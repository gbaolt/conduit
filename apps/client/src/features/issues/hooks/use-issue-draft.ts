'use client';

import { useState } from 'react';

type Details = { source?: string };

/**
 * A text field that edits a copy of the saved value. A person saves on blur (or Enter in the title), an agent's
 * value saves at once, and live changes leave an unfinished draft intact.
 */
export function useIssueDraft({
  value,
  revision,
  required,
  validate,
  onSave,
}: {
  value: string;
  revision: number;
  required?: boolean;
  validate?: (next: string) => boolean;
  onSave: (next: string, revision: number, onSettled: () => void) => void;
}) {
  // Keep the revision from the first keystroke, even if the live stream updates this field.
  const [draft, setDraft] = useState<{
    text: string;
    revision: number;
    submitted?: boolean;
  } | null>(null);

  const save = (text: string, seen: number) => {
    const next = required ? text.trim() : text;

    if (next === value || (required && !next)) {
      setDraft(null);
      return;
    }

    if (validate && !validate(next)) return;

    const submitted = { text: next, revision: seen, submitted: true };
    setDraft(submitted);

    onSave(next, seen, () =>
      setDraft((current) => (current === submitted ? null : current))
    );
  };

  const commit = () => {
    if (draft && !draft.submitted) save(draft.text, draft.revision);
  };

  return {
    value: draft?.text ?? value,
    onValueChange: (next: string, details: Details) => {
      const seen = draft?.revision ?? revision;
      if (details.source === 'agent') save(next, seen);
      else setDraft({ text: next, revision: seen });
    },
    onBlur: commit,
    save: commit,
  };
}
