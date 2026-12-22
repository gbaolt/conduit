import type { WorkspaceMember } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { Skeleton } from '@conduit/ui/components/skeleton';
import { cn } from '@conduit/ui/lib/utils';
import { IconAlertTriangle, IconHash, IconUserOff } from '@tabler/icons-react';

const SKELETON_SECTIONS = [
  { heading: 'w-34', meta: 'w-13', rows: ['w-22', 'w-16', 'w-26'] },
  { heading: 'w-28', meta: 'w-16', rows: ['w-52', 'w-66'] },
  { heading: 'w-22', meta: 'w-28', rows: ['w-36', 'w-44'] },
];

/** Sections and rows the size of loaded ones. */
export function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Loading profile">
      {SKELETON_SECTIONS.map(({ heading, meta, rows }) => (
        <div key={heading} className="px-4 pt-6">
          <div className="flex h-7 items-center">
            <Skeleton className={cn('h-3.5', heading)} />
          </div>
          {rows.map((width) => (
            <div
              key={width}
              className="flex h-9 items-center gap-2.5 pointer-coarse:h-11"
            >
              <Skeleton className="size-4 shrink-0" />
              <Skeleton className={cn('h-3.5', width)} />
              <Skeleton className={cn('ml-auto h-3.5', meta)} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function ProfileError({ onRetry }: { onRetry: () => void }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconAlertTriangle />
        </EmptyMedia>
        <EmptyTitle>Couldn&apos;t load this profile</EmptyTitle>
        <EmptyDescription>
          Check your connection and try again.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function ProfileUnavailable() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconUserOff />
        </EmptyMedia>
        <EmptyTitle>This profile isn&apos;t available</EmptyTitle>
        <EmptyDescription>
          The person may no longer be in this workspace.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function nothingSharedCopy(person: WorkspaceMember, isSelf: boolean) {
  const firstName = person.name.split(' ')[0];
  if (person.status === 'deactivated') {
    return {
      title: 'Nothing to show',
      description: `${firstName} has no open issues or shared files that you can see.`,
    };
  }
  if (isSelf) {
    return {
      title: 'Nothing here yet',
      description:
        'Your channels, assigned issues and shared files will show here.',
    };
  }
  return {
    title: 'Nothing in common yet',
    description: `Channels you share with ${firstName}, and their issues and files, will show here.`,
  };
}

export function ProfileNothingShared({
  person,
  isSelf,
  onAdd,
}: {
  person: WorkspaceMember;
  isSelf: boolean;
  onAdd?: () => void;
}) {
  const { title, description } = nothingSharedCopy(person, isSelf);

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia>
          <IconHash className="text-muted-foreground size-6" />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {onAdd && (
        <EmptyContent>
          <Button variant="secondary" size="sm" onClick={onAdd}>
            Add to a channel
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}
