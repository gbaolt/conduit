'use client';

import type { Calendar } from '@conduit/ui/components/calendar';
import { Skeleton } from '@conduit/ui/components/skeleton';
import * as React from 'react';

const LazyCalendar = React.lazy(() =>
  import('@conduit/ui/components/calendar').then((module) => ({
    default: module.Calendar,
  }))
);

export function DataTableCalendar(
  props: React.ComponentProps<typeof Calendar>
) {
  return (
    <div data-slot="data-table-calendar" className="mx-auto w-fit">
      <React.Suspense fallback={<DataTableCalendarSkeleton {...props} />}>
        <LazyCalendar {...props} />
      </React.Suspense>
    </div>
  );
}

function DataTableCalendarSkeleton({
  month,
  defaultMonth,
  today,
  fixedWeeks,
  weekStartsOn = 0,
}: React.ComponentProps<typeof Calendar>) {
  const shown = month ?? defaultMonth ?? today?.slice(0, 7);
  const [year, monthNumber] = shown
    ? shown.split('-').map(Number)
    : [new Date().getFullYear(), new Date().getMonth() + 1];
  const monthIndex = (monthNumber ?? 1) - 1;
  const firstDay = new Date(year ?? 0, monthIndex, 1).getDay();
  const days = new Date(year ?? 0, monthIndex + 1, 0).getDate();
  const offset = (firstDay - weekStartsOn + 7) % 7;
  const weeks = fixedWeeks ? 6 : Math.ceil((offset + days) / 7);

  return (
    <div
      role="status"
      aria-label="Loading calendar"
      data-slot="data-table-calendar-skeleton"
      className="p-2"
    >
      <Skeleton
        className="w-49"
        style={{ height: `calc(${44 + weeks * 36}px + 8rem / 7)` }}
      />
    </div>
  );
}
