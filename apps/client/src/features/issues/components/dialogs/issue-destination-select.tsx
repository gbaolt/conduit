'use client';

import { canChannel } from '@conduit/contract';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@conduit/ui/components/select';
import { IconHash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';

import { channelsQuery } from '@/services/channels/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

/** Channels the viewer can file an issue in: open, with Issues on, and where they may post. */
export function useIssueDestinations() {
  const role = useWorkspaceRole();
  const { data } = useQuery(channelsQuery);
  return (data ?? []).filter(
    (channel) =>
      !channel.archivedAt &&
      Boolean(channel.issuePrefix) &&
      canChannel('sendMessage', role, channel)
  );
}

/** The channel the new issue posts its card in. Shows "Choose a channel" until one is picked. */
export function IssueDestinationSelect({
  value,
  onValueChange,
  invalid,
  disabled,
}: {
  value: string;
  onValueChange: (roomId: string) => void;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const destinations = useIssueDestinations();

  return (
    <Select
      value={value || null}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === 'string' && next) onValueChange(next);
      }}
    >
      <SelectTrigger
        aria-label="Channel"
        aria-invalid={invalid || undefined}
        className="w-full"
      >
        <IconHash aria-hidden />
        <SelectValue placeholder="Choose a channel" />
      </SelectTrigger>
      <SelectContent>
        {destinations.map((channel) => (
          <SelectItem key={channel.id} value={channel.id} label={channel.name}>
            {channel.name}
            <span aria-hidden className="text-muted-foreground ml-auto text-xs">
              {channel.issuePrefix}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
