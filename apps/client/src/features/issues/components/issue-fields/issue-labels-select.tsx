'use client';

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@conduit/ui/components/combobox';
import { IconTag } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import {
  issueFieldTrigger,
  type IssueFieldVariant,
  useComboboxTriggerFocus,
} from './issue-field-trigger';
import { IssueLabelColorPicker } from './issue-label-color-picker';
import { IssueLabelDot, labelKey, nextLabelColor } from './issue-label-dot';

type Label = { name: string; color: string };

const MAX_LABELS = 50;
// The prefix cannot clash with a label key, which never starts with a control character.
const CREATE = '\u0000create:';

/** A field lists every label. A chip has room for the first one and a count of the rest. */
function IssueLabelsValue({
  labels,
  variant,
}: {
  labels: Label[];
  variant: IssueFieldVariant;
}) {
  const shown = variant === 'chip' ? labels.slice(0, 1) : labels;
  const hidden = labels.length - shown.length;

  return (
    <>
      {(variant === 'field' || labels.length === 0) && (
        <IconTag data-icon="inline-start" />
      )}
      {labels.length === 0 ? (
        <span className="flex-1 truncate text-left">
          {variant === 'chip' ? 'No labels' : 'None'}
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {shown.map((each) => (
            <span
              key={labelKey(each.name)}
              className="flex min-w-0 items-center gap-1"
            >
              <IssueLabelDot color={each.color} />
              <span className="truncate">{each.name}</span>
            </span>
          ))}
        </span>
      )}
      {hidden > 0 && (
        <span className="text-muted-foreground shrink-0 tabular-nums">
          +{hidden}
        </span>
      )}
    </>
  );
}

export function IssueLabelsSelect({
  roomId,
  value,
  onValueChange,
  disabled,
  variant = 'field',
  'aria-label': label = 'Labels',
}: {
  roomId: string;
  value: Label[];
  onValueChange: (labels: Label[]) => void;
  disabled?: boolean;
  variant?: IssueFieldVariant;
  'aria-label'?: string;
}) {
  const { data, isPending } = useInfiniteQuery(roomIssuesQuery(roomId));
  const [query, setQuery] = useState('');
  const [pickedColor, setPickedColor] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const colorPicker = useRef<HTMLDivElement>(null);
  const { trigger, setTrigger, onOpenChange } = useComboboxTriggerFocus();

  const options = new Map<string, Label>();
  for (const issue of flattenIssues(data)) {
    for (const each of issue.labels) {
      const key = labelKey(each.name);
      if (!options.has(key)) options.set(key, each);
    }
  }
  for (const each of value) options.set(labelKey(each.name), each);

  const typed = query.trim();
  // Until the channel's issues load, every color looks unused.
  const canCreate =
    !isPending &&
    typed !== '' &&
    value.length < MAX_LABELS &&
    !options.has(labelKey(typed));
  const newColor = pickedColor ?? nextLabelColor(options.values());

  // The combobox closes when focus leaves its input, and the color picker sits outside it.
  const movesToColorPicker = (event?: Event) => {
    const picker = colorPicker.current;
    if (!picker) return false;
    if (event instanceof KeyboardEvent)
      return (
        event.key === 'Tab' &&
        !event.shiftKey &&
        !picker.contains(event.target as Node)
      );
    return (
      event instanceof FocusEvent &&
      picker.contains(event.relatedTarget as Node | null)
    );
  };

  return (
    <Combobox
      multiple
      value={value.map((each) => labelKey(each.name))}
      disabled={disabled}
      itemToLabel={(key) => options.get(key)?.name ?? key}
      query={query}
      onQueryChange={setQuery}
      onOpenChange={(open, details) => {
        if (
          !open &&
          details.reason === 'focus-out' &&
          movesToColorPicker(details.event)
        ) {
          details.cancel();
          return;
        }
        onOpenChange(open, details);
        if (!open) setPickedColor(null);
      }}
      onValueChange={(keys) => {
        const picked: Label[] = [];
        for (const key of Array.isArray(keys) ? keys : []) {
          const found = key.startsWith(CREATE)
            ? { name: key.slice(CREATE.length), color: newColor }
            : options.get(key);
          if (
            found &&
            !picked.some((p) => labelKey(p.name) === labelKey(found.name))
          )
            picked.push(found);
        }
        onValueChange(picked.slice(0, MAX_LABELS));
        if (picked.length > value.length) {
          setQuery('');
          setPickedColor(null);
        }
      }}
    >
      <ComboboxTrigger
        ref={setTrigger}
        className={issueFieldTrigger(variant, value.length === 0)}
        aria-label={label}
      >
        <IssueLabelsValue labels={value} variant={variant} />
      </ComboboxTrigger>
      <ComboboxContent anchor={trigger} className="data-[chips=true]:min-w-56">
        <ComboboxInput
          ref={input}
          autoFocus
          showTrigger={false}
          aria-label="Search labels"
          placeholder="Search or create a label"
        />
        <ComboboxEmpty>No labels found.</ComboboxEmpty>
        <ComboboxList>
          {[...options].map(([key, each]) => (
            <ComboboxItem key={key} value={key} label={each.name}>
              <IssueLabelDot color={each.color} />
              {each.name}
            </ComboboxItem>
          ))}
          {canCreate && (
            <ComboboxItem
              value={`${CREATE}${typed}`}
              label={`Create label “${typed}”`}
            >
              <IssueLabelDot color={newColor} />
              Create label “{typed}”
            </ComboboxItem>
          )}
        </ComboboxList>
        {canCreate && (
          <IssueLabelColorPicker
            ref={colorPicker}
            value={newColor}
            onValueChange={(color) => {
              setPickedColor(color);
              input.current?.focus();
            }}
          />
        )}
      </ComboboxContent>
    </Combobox>
  );
}
