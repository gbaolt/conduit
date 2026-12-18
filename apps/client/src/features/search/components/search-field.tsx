'use client';

import {
  parseSearchQuery,
  type SearchFilter,
  withoutFilter,
} from '@conduit/contract';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@conduit/ui/components/input-group';
import { Tag } from '@conduit/ui/components/tag';
import {
  type TriggerDefinition,
  TriggerMenu,
  TriggerMenuContent,
  type TriggerMenuDataItem,
  type TriggerMenuFilter,
  TriggerMenuFooter,
  TriggerMenuFooterDescription,
  TriggerMenuFooterTitle,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuItemIcon,
  TriggerMenuItemLabel,
  TriggerMenuList,
  TriggerMenuStatus,
} from '@conduit/ui/components/trigger-menu';
import { IconHash, IconLock, IconSearch } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useQueryStates } from 'nuqs';
import { useEffect, useMemo, useRef, useState } from 'react';

import { UserAvatar } from '@/components/user-avatar';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { channelsQuery } from '@/services/channels/queries';
import { useWorkspaceMembers } from '@/services/workspaces/hooks';

import { searchParams } from '../lib/search-params';

const SUGGESTIONS_MAX = 6;

type Suggestion = TriggerMenuDataItem & {
  detail: string;
  icon: React.ReactNode;
};

// A name may be typed after an opening quote, as in `from:@"Jane`.
const matchesName: TriggerMenuFilter = (item, query) => {
  const needle = query.replace(/^"/, '').toLowerCase();
  return [item.label, ...(item.keywords ?? [])].some((text) =>
    text.toLowerCase().includes(needle)
  );
};

const insertName: TriggerDefinition['insert'] = (item, { match }) =>
  `${match.trigger}${/\s/.test(item.label) ? `"${item.label}"` : item.label} `;

function filterLabel(filter: SearchFilter) {
  switch (filter.key) {
    case 'in':
      return `in ${filter.target === 'channel' ? '#' : '@'}${filter.name}`;
    case 'from':
      return `from @${filter.name}`;
    case 'has':
      return 'has a file';
    default:
      return `${filter.key} ${filter.date}`;
  }
}

/** The `in:` and `from:` triggers with the channels or people each suggests, and every suggestion by value. */
function useSuggestions() {
  const { data: channels = [] } = useQuery(channelsQuery);
  const { data: members = [] } = useWorkspaceMembers();

  return useMemo(() => {
    const rooms: Suggestion[] = channels
      .filter((channel) => !channel.archivedAt)
      .map((channel) => ({
        value: channel.id,
        label: channel.name,
        detail:
          channel.topic ||
          `${channel.memberCount} ${channel.memberCount === 1 ? 'member' : 'members'}`,
        icon: channel.visibility === 'private' ? <IconLock /> : <IconHash />,
      }));
    const people: Suggestion[] = members
      .filter((member) => member.status === 'active')
      .map((member) => ({
        value: member.userId,
        label: member.name,
        keywords: [member.email],
        detail: member.email,
        icon: (
          <UserAvatar
            name={member.name}
            image={member.image}
            className="size-6"
          />
        ),
      }));
    const trigger = (char: string, items: Suggestion[]): TriggerDefinition => ({
      char,
      items,
      pattern: /\S/u,
      filter: matchesName,
      maxVisible: SUGGESTIONS_MAX,
      insert: insertName,
    });
    return {
      triggers: [
        trigger('in:#', rooms),
        trigger('in:@', people),
        trigger('from:@', people),
      ],
      byValue: new Map([...rooms, ...people].map((item) => [item.value, item])),
    };
  }, [channels, members]);
}

/** The query field. Each filter typed shows as a chip under it, and `in:` or `from:` suggests names. */
export function SearchField() {
  const [{ q }, setParams] = useQueryStates(searchParams);
  const [draft, setDraft] = useState(q);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const debounced = useDebouncedValue(draft, 300);
  // The last `q` this field wrote, so a `q` set from elsewhere, such as an empty state's button, replaces the draft.
  const written = useRef(q);
  const { triggers, byValue } = useSuggestions();

  const write = (text: string) => {
    written.current = text.trim();
    void setParams({ q: written.current || null });
  };

  useEffect(() => {
    if (debounced.trim() !== written.current) write(debounced);
    // Only a settled draft writes the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  useEffect(() => {
    if (q === written.current) return;
    written.current = q;
    setDraft(q);
  }, [q]);

  const commit = (text: string) => {
    setDraft(text);
    write(text);
  };

  const active = highlighted ? byValue.get(highlighted) : undefined;
  const { filters } = parseSearchQuery(draft);

  return (
    <div className="flex flex-col gap-2">
      <TriggerMenu triggers={triggers} onHighlight={setHighlighted}>
        <InputGroup className="h-10">
          <InputGroupAddon>
            <IconSearch />
          </InputGroupAddon>
          <TriggerMenuInput
            render={<InputGroupInput type="search" />}
            aria-label="Search"
            placeholder="Search messages, files, channels, and people"
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
        </InputGroup>
        <TriggerMenuStatus />
        <TriggerMenuContent align="start">
          <TriggerMenuList aria-label="Suggestions">
            {(state) =>
              (state.items as TriggerMenuDataItem[]).map((item) => {
                const suggestion = byValue.get(item.value);
                return (
                  <TriggerMenuItem
                    key={item.value}
                    value={item.value}
                    label={item.label}
                    className="h-9"
                  >
                    <TriggerMenuItemIcon>
                      {suggestion?.icon}
                    </TriggerMenuItemIcon>
                    <TriggerMenuItemLabel>{item.label}</TriggerMenuItemLabel>
                  </TriggerMenuItem>
                );
              })
            }
          </TriggerMenuList>
          {active && (
            <TriggerMenuFooter>
              <TriggerMenuFooterTitle>{active.label}</TriggerMenuFooterTitle>
              <TriggerMenuFooterDescription>
                {active.detail}
              </TriggerMenuFooterDescription>
            </TriggerMenuFooter>
          )}
        </TriggerMenuContent>
      </TriggerMenu>
      {filters.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Filters">
          {filters.map((filter) => (
            <Tag
              key={filter.raw}
              showCloseButton
              closeLabel={`Remove ${filterLabel(filter)}`}
              onClose={() => commit(withoutFilter(draft, filter))}
            >
              {filterLabel(filter)}
            </Tag>
          ))}
        </div>
      )}
    </div>
  );
}
