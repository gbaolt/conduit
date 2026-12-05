'use client';

import { Input } from '@conduit/ui/components/input';
import { cn } from '@conduit/ui/lib/utils';
import {
  type ReactTable,
  type RowData,
  Subscribe,
} from '@tanstack/react-table';
import type * as React from 'react';

import { DataTableViewOptions } from '@/components/data-table/data-table-view-options';
import type { DataTableFeatures } from '@/lib/data-table-features';

interface DataTableAdvancedToolbarProps<
  TData extends RowData,
> extends React.ComponentProps<'div'> {
  table: ReactTable<DataTableFeatures, TData, unknown>;
  globalFilterPlaceholder?: string;
}

export function DataTableAdvancedToolbar<TData extends RowData>({
  table,
  globalFilterPlaceholder,
  children,
  className,
  ...props
}: DataTableAdvancedToolbarProps<TData>) {
  return (
    <div
      data-slot="data-table-advanced-toolbar"
      className={cn(
        'flex w-full flex-wrap items-start justify-between gap-2 p-1',
        className
      )}
      {...props}
    >
      <div className="flex min-w-[min(100%,24rem)] flex-1 flex-wrap items-center gap-2">
        {globalFilterPlaceholder &&
          table.options.enableGlobalFilter !== false && (
            <Subscribe
              source={table.atoms.globalFilter}
              selector={(globalFilter) =>
                typeof globalFilter === 'string' ||
                typeof globalFilter === 'number'
                  ? String(globalFilter)
                  : ''
              }
            >
              {(globalFilter) => (
                <Input
                  aria-label={globalFilterPlaceholder}
                  placeholder={globalFilterPlaceholder}
                  value={globalFilter}
                  onChange={(event) =>
                    table.setGlobalFilter(event.target.value)
                  }
                  className="h-8 w-40 text-ellipsis lg:w-56"
                />
              )}
            </Subscribe>
          )}
        {children}
      </div>
      <div className="ms-auto flex items-center gap-2">
        <DataTableViewOptions table={table} align="end" />
      </div>
    </div>
  );
}
