import {
  ROOM_LIBRARY_QUERY_MAX,
  type RoomLibraryFilter,
  type RoomLibrarySort,
} from '@conduit/contract';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@conduit/ui/components/input-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@conduit/ui/components/select';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@conduit/ui/components/toggle-group';
import { IconSearch, IconX } from '@tabler/icons-react';

import { LIBRARY_FILTERS, LIBRARY_SORTS } from '../../lib/room-library';

/** The search field. Escape and the clear button empty it. */
export function RoomLibrarySearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <InputGroup>
      <InputGroupAddon>
        <IconSearch />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        aria-label="Search files and links"
        placeholder="Search files, canvases, and links"
        maxLength={ROOM_LIBRARY_QUERY_MAX}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.preventDefault();
            onChange('');
          }
        }}
        className="[&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label="Clear search"
            onClick={() => onChange('')}
          >
            <IconX />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

/** All, Files, Media, Links: one is always selected. */
export function RoomLibraryFilters({
  value,
  onChange,
}: {
  value: RoomLibraryFilter;
  onChange: (value: RoomLibraryFilter) => void;
}) {
  return (
    <ToggleGroup
      variant="outline"
      size="sm"
      spacing={0}
      aria-label="Filter by type"
      value={[value]}
      onValueChange={([next]) => {
        const picked = LIBRARY_FILTERS.find((item) => item.value === next);
        if (picked) onChange(picked.value);
      }}
    >
      {LIBRARY_FILTERS.map((item) => (
        <ToggleGroupItem key={item.value} value={item.value}>
          {item.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** Newest or oldest first. */
export function RoomLibrarySortSelect({
  value,
  onChange,
}: {
  value: RoomLibrarySort;
  onChange: (value: RoomLibrarySort) => void;
}) {
  return (
    <Select
      items={LIBRARY_SORTS}
      value={value}
      onValueChange={(next) => {
        const picked = LIBRARY_SORTS.find((item) => item.value === next);
        if (picked) onChange(picked.value);
      }}
    >
      <SelectTrigger size="sm" aria-label="Sort by" className="w-24">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {LIBRARY_SORTS.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
