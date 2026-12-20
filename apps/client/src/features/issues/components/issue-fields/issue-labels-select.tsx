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
import { IconPlus, IconTag } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import {
  issueFieldTrigger,
  useComboboxTriggerFocus,
} from './issue-field-trigger';
import { IssueLabelDot, labelColorFor, labelKey } from './issue-label-dot';

type Label = { name: string; color: string };

const MAX_LABELS = 50;
// The prefix cannot clash with a label key, which never starts with a control character.
const CREATE = '\u0000create:';

function newLabel(name: string, options: Map<string, Label>) {
  return options.has(labelKey(name))
    ? undefined
    : { name, color: labelColorFor(name) };
}

export function IssueLabelsSelect({
  roomId,
  value,
  onValueChange,
  disabled,
  'aria-label': label = 'Labels',
}: {
  roomId: string;
  value: Label[];
  onValueChange: (labels: Label[]) => void;
  disabled?: boolean;
  'aria-label'?: string;
}) {
  const { data } = useInfiniteQuery(roomIssuesQuery(roomId));
  const [query, setQuery] = useState('');
  const {
    trigger,
    setTrigger,
    setContent,
    onOpenChange,
    onOpenChangeComplete,
  } = useComboboxTriggerFocus();

  const options = new Map<string, Label>();
  for (const issue of flattenIssues(data)) {
    for (const each of issue.labels) {
      const key = labelKey(each.name);
      if (!options.has(key)) options.set(key, each);
    }
  }
  for (const each of value) options.set(labelKey(each.name), each);

  const typed = query.trim();
  const canCreate =
    typed !== '' && value.length < MAX_LABELS && !options.has(labelKey(typed));

  return (
    <Combobox
      multiple
      value={value.map((each) => labelKey(each.name))}
      disabled={disabled}
      itemToLabel={(key) => options.get(key)?.name ?? key}
      query={query}
      onQueryChange={setQuery}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
      onValueChange={(keys) => {
        const picked: Label[] = [];
        for (const key of Array.isArray(keys) ? keys : []) {
          const found = key.startsWith(CREATE)
            ? newLabel(key.slice(CREATE.length), options)
            : options.get(key);
          if (
            found &&
            !picked.some((p) => labelKey(p.name) === labelKey(found.name))
          )
            picked.push(found);
        }
        onValueChange(picked.slice(0, MAX_LABELS));
        if (picked.length > value.length) setQuery('');
      }}
    >
      <ComboboxTrigger
        ref={setTrigger}
        className={issueFieldTrigger}
        aria-label={label}
      >
        <IconTag data-icon="inline-start" />
        {value.length === 0 ? (
          <span className="flex-1 truncate text-left">None</span>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-2 text-left">
            {value.map((each) => (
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
      </ComboboxTrigger>
      <ComboboxContent ref={setContent} anchor={trigger}>
        <ComboboxInput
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
              <IconPlus />
              Create label “{typed}”
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
