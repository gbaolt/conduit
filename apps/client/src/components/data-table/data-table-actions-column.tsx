'use client';

import { Button } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import { IconDots } from '@tabler/icons-react';
import type {
  CellContext,
  ColumnDef,
  Row,
  RowData,
} from '@tanstack/react-table';
import type * as React from 'react';

import type { DataTableFeatures } from '@/lib/data-table-features';

interface GetDataTableActionsColumnOptions<TData extends RowData> extends Omit<
  Partial<ColumnDef<DataTableFeatures, TData>>,
  'id' | 'header' | 'cell'
> {
  actions: (context: CellContext<DataTableFeatures, TData>) => React.ReactNode;
  getAriaLabel?: (row: Row<DataTableFeatures, TData>) => string;
  contentClassName?: string;
}

export function getDataTableActionsColumn<TData extends RowData>({
  actions,
  getAriaLabel = (row) => `Open actions for row ${row.getDisplayIndex() + 1}`,
  contentClassName,
  size = 48,
  enableHiding = false,
  enableSorting = false,
  ...props
}: GetDataTableActionsColumnOptions<TData>): ColumnDef<
  DataTableFeatures,
  TData
> {
  return {
    id: 'actions',
    header: () => <span className="sr-only">Actions</span>,
    cell: (context) => (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label={getAriaLabel(context.row)}
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground data-popup-open:bg-accent"
            />
          }
        >
          <IconDots />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={contentClassName}>
          {actions(context)}
        </DropdownMenuContent>
      </DropdownMenu>
    ),
    size,
    enableHiding,
    enableSorting,
    ...props,
  };
}
