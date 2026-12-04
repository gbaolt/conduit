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
    <React.Suspense fallback={<DataTableCalendarSkeleton />}>
      <LazyCalendar {...props} />
    </React.Suspense>
  );
}

function DataTableCalendarSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading calendar"
      data-slot="data-table-calendar-skeleton"
      className="p-2"
    >
      <Skeleton className="h-70 w-49" />
    </div>
  );
}
