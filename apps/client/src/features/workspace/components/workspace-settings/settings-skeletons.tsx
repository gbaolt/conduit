import { Skeleton } from '@conduit/ui/components/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@conduit/ui/components/table';

/** Stands in for a settings view while the admin check runs: the 32px title, the 20px line, and a panel. */
export function SettingsPageSkeleton() {
  return (
    <div role="status" aria-label="Loading settings">
      <div className="flex flex-col gap-1.5 pb-8">
        <div className="flex h-8 items-center">
          <Skeleton className="h-6 w-40" />
        </div>
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-72" />
        </div>
      </div>
      <Skeleton className="h-27 w-full rounded-xl" />
    </div>
  );
}

const ROWS = ['w-24 sm:w-44', 'w-20 sm:w-36', 'w-28 sm:w-48'];

export function SettingsInvitationsSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading invitations"
      data-stable-gutter=""
      className="flex w-full flex-col gap-2.5"
    >
      <div
        aria-hidden="true"
        className="flex w-full flex-wrap items-start justify-between gap-2 p-1"
      >
        <div className="flex min-w-[min(100%,24rem)] flex-1 flex-wrap items-center gap-2">
          <Skeleton className="h-8 w-40 rounded-md lg:w-56" />
          <Skeleton className="h-8 w-[74.5px] rounded-md" />
        </div>
        <div className="ms-auto flex items-center gap-2">
          <Skeleton className="h-8 w-[72.9px] rounded-md" />
        </div>
      </div>
      <div aria-hidden="true" className="overflow-hidden rounded-md border">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10">
                <Skeleton className="size-4 rounded-[4px]" />
              </TableHead>
              <TableHead className="w-[calc(100%-204px)] max-sm:px-1 sm:w-[calc(100%-428px)]">
                Email
              </TableHead>
              <TableHead className="w-18">Role</TableHead>
              <TableHead className="hidden w-28 sm:table-cell">
                Invited by
              </TableHead>
              <TableHead className="hidden w-28 text-right sm:table-cell">
                Expires
              </TableHead>
              <TableHead className="w-23 pe-4">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ROWS.map((width) => (
              <TableRow key={width} className="hover:bg-transparent">
                <TableCell>
                  <Skeleton className="size-4 rounded-[4px]" />
                </TableCell>
                <TableCell className="max-sm:px-1">
                  <Skeleton className={`h-4 max-w-full ${width}`} />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-12 max-w-full sm:w-14" />
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <Skeleton className="h-4 w-24 max-w-full" />
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <Skeleton className="ms-auto h-4 w-20 max-w-full" />
                </TableCell>
                <TableCell className="pe-4">
                  <Skeleton className="ms-auto h-8 w-14 max-w-full rounded-md sm:w-17" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

const MEMBER_ROWS = [
  { name: 'w-28', email: 'w-36' },
  { name: 'w-24', email: 'w-40' },
  { name: 'w-32', email: 'w-32' },
];

/** Stands in for `MembersView`: its header, the data-table toolbar, and three 60px member rows. */
export function SettingsMembersSkeleton() {
  return (
    <div data-stable-gutter="" role="status" aria-label="Loading members">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-8">
        <div className="flex flex-col gap-1.5">
          <div className="flex h-8 items-center">
            <Skeleton className="h-6 w-32" />
          </div>
          <div className="flex h-5 items-center">
            <Skeleton className="h-3.5 w-56" />
          </div>
        </div>
        <Skeleton className="h-8 w-30 rounded-md" />
      </div>
      <div className="flex w-full flex-col gap-2.5">
        <div className="flex w-full flex-wrap items-start justify-between gap-2 p-1">
          <div className="flex min-w-[min(100%,24rem)] flex-1 flex-wrap items-center gap-2">
            <Skeleton className="h-8 w-40 rounded-md lg:w-56" />
            <Skeleton className="h-8 w-[74.5px] rounded-md" />
          </div>
          <div className="ms-auto flex items-center gap-2">
            <Skeleton className="h-8 w-18 rounded-md" />
          </div>
        </div>
        <div className="overflow-hidden rounded-md border">
          <Table className="table-fixed">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10 pr-0">
                  <Skeleton className="size-4 rounded-[4px]" />
                </TableHead>
                <TableHead className="w-[calc(100%-154px)] sm:w-[calc(100%-432px)]">
                  Member
                </TableHead>
                <TableHead className="w-16.5 sm:w-24">Role</TableHead>
                <TableHead className="hidden w-30 sm:table-cell">
                  Status
                </TableHead>
                <TableHead className="hidden w-32 text-right sm:table-cell">
                  Joined
                </TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody aria-hidden>
              {MEMBER_ROWS.map((row) => (
                <TableRow key={row.name} className="hover:bg-transparent">
                  <TableCell className="pr-0">
                    <Skeleton className="size-4 rounded-[4px]" />
                  </TableCell>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                      <Skeleton className="size-8 shrink-0 rounded-full sm:size-9" />
                      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                        <Skeleton className={`h-4 max-w-full ${row.name}`} />
                        <Skeleton className={`h-3.5 max-w-full ${row.email}`} />
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-12 max-w-full" />
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Skeleton className="h-4 w-12 max-w-full" />
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Skeleton className="ms-auto h-4 w-20" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="ms-auto size-8 rounded-md" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
