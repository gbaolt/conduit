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
  ISOWeek,
}: React.ComponentProps<typeof Calendar>) {
  const displayedMonth = month ?? defaultMonth ?? today ?? new Date();
  const year = displayedMonth.getFullYear();
  const monthIndex = displayedMonth.getMonth();
  const firstDay = new Date(year, monthIndex, 1).getDay();
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const offset = (firstDay - (ISOWeek ? 1 : weekStartsOn) + 7) % 7;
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
