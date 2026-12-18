'use client';

import type { WorkspaceMember } from '@conduit/contract';
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  comboboxVisibleItems,
  useComboboxAnchor,
} from '@conduit/ui/components/combobox';

export type Person = Pick<WorkspaceMember, 'userId' | 'name'>;

/** Chips and a search box over `people`. */
export function PeoplePicker({
  people,
  selected,
  onChange,
  emptyText,
}: {
  people: Person[];
  selected: Person[];
  onChange: (selected: Person[]) => void;
  emptyText: string;
}) {
  const anchor = useComboboxAnchor();

  return (
    <Combobox
      multiple
      autoHighlight
      items={people.map((person) => ({ value: person, label: person.name }))}
      value={selected}
      onValueChange={onChange}
      itemToValue={(person) => person.userId}
      itemToLabel={(person) => person.name}
      isItemEqualToValue={(a: Person, b: Person) => a.userId === b.userId}
    >
      <ComboboxChips ref={anchor}>
        {selected.map((person) => (
          <ComboboxChip key={person.userId} value={person}>
            {person.name}
          </ComboboxChip>
        ))}
        <ComboboxChipsInput
          autoFocus
          aria-label="Search people"
          placeholder={selected.length ? '' : 'Search people'}
        />
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{emptyText}</ComboboxEmpty>
        <ComboboxList>
          {(state) =>
            comboboxVisibleItems(state.items, people).map((person) => (
              <ComboboxItem key={person.userId} value={person}>
                {person.name}
              </ComboboxItem>
            ))
          }
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
