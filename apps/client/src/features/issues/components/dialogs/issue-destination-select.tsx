'use client';

import { canChannel } from '@conduit/contract';
import {
  Alert,
  AlertAction,
  AlertDescription,
} from '@conduit/ui/components/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@conduit/ui/components/select';
import { IconHash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';

import { StatusButton } from '@/components/async/status-button';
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
  const query = useQuery(channelsQuery);
  const destinations = useIssueDestinations();

  if (query.isError && !query.data) {
    return (
      <Alert variant="destructive" className="items-center">
        <AlertDescription>Could not load channels.</AlertDescription>
        <AlertAction>
          <StatusButton
            type="button"
            variant="outline"
            size="xs"
            status={query.isFetching ? 'loading' : 'idle'}
            onClick={() => void query.refetch()}
          >
            Try again
          </StatusButton>
        </AlertAction>
      </Alert>
    );
  }

  return (
    <Select
      value={value || null}
      disabled={disabled || (!query.data && query.isLoading)}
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
        {!query.isLoading && destinations.length === 0 && (
          <SelectItem value="__empty" disabled>
            No channels have Issues turned on yet.
          </SelectItem>
        )}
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
