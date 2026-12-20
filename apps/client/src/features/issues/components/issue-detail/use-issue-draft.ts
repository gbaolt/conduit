import { useState } from 'react';

type Details = { source?: string };

/**
 * A text field that edits a copy of the saved value. A person saves on blur (or Enter in the title), an agent's
 * value saves at once, and a saved value that changes elsewhere replaces the copy.
 */
export function useIssueDraft({
  value,
  required,
  onSave,
}: {
  value: string;
  required?: boolean;
  onSave: (next: string) => void;
}) {
  const [saved, setSaved] = useState(value);
  const [draft, setDraft] = useState(value);
  if (value !== saved) {
    setSaved(value);
    setDraft(value);
  }

  const save = (next: string) => {
    const text = required ? next.trim() : next;
    if (text === value || (required && !text)) setDraft(value);
    else onSave(text);
  };

  return {
    value: draft,
    onValueChange: (next: string, details: Details) => {
      setDraft(next);
      if (details.source === 'agent') save(next);
    },
    onBlur: () => save(draft),
    save: () => save(draft),
  };
}
