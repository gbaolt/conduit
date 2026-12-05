'use client';

import { Button } from '@conduit/ui/components/button';
import { useDirection } from '@conduit/ui/components/direction';
import {
  Faceted,
  FacetedContent,
  FacetedEmpty,
  FacetedGroup,
  FacetedInput,
  FacetedItem,
  FacetedItemIndicator,
  FacetedList,
  FacetedTrigger,
} from '@conduit/ui/components/faceted';
import { cn } from '@conduit/ui/lib/utils';
import {
  IconAdjustments,
  IconAdjustmentsHorizontal,
  IconSettings,
} from '@tabler/icons-react';
import {
  type ReactTable,
  type RowData,
  Subscribe,
} from '@tanstack/react-table';
import * as React from 'react';

import type { DataTableFeatures } from '@/lib/data-table-features';

interface DataTableViewOptionsProps<
  TData extends RowData,
> extends React.ComponentProps<typeof FacetedContent> {
  table: ReactTable<DataTableFeatures, TData, unknown>;
  disabled?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  triggerRef?: React.Ref<HTMLButtonElement>;
}

export function DataTableViewOptions<TData extends RowData>({
  table,
  disabled,
  open,
  defaultOpen,
  onOpenChange,
  triggerRef,
  className,
  ...props
}: DataTableViewOptionsProps<TData>) {
  const dir = useDirection();
  const columns = React.useMemo(
    () =>
      table
        .getAllLeafColumns()
        .filter(
          (column) => column.accessorFn !== undefined && column.getCanHide()
        ),
    [table]
  );

  return (
    <Subscribe source={table.atoms.columnVisibility}>
      {(columnVisibility) => (
        <Faceted
          multiple
          open={open}
          defaultOpen={defaultOpen}
          onOpenChange={onOpenChange}
          value={columns
            .filter((column) => columnVisibility[column.id] !== false)
            .map((column) => column.id)}
        >
          <FacetedTrigger
            render={
              <Button
                ref={triggerRef}
                aria-label="View columns"
                variant="outline"
                size="sm"
                className="ms-auto"
                disabled={disabled}
              />
            }
          >
            <IconAdjustmentsHorizontal
              data-icon="inline-start"
              className="text-muted-foreground"
            />
            View
          </FacetedTrigger>
          <FacetedContent
            aria-label="Columns"
            dir={dir}
            align="center"
            className={cn('w-44', className)}
            {...props}
          >
            <FacetedInput placeholder="Search columns..." />
            <FacetedList>
              <FacetedEmpty>No columns found.</FacetedEmpty>
              <FacetedGroup>
                {columns.map((column) => (
                  <FacetedItem
                    key={column.id}
                    value={column.id}
                    onSelect={() => column.toggleVisibility()}
                  >
                    <bdi className="truncate">
                      {column.columnDef.meta?.label ?? column.id}
                    </bdi>
                    <FacetedItemIndicator />
                  </FacetedItem>
                ))}
              </FacetedGroup>
            </FacetedList>
          </FacetedContent>
        </Faceted>
      )}
    </Subscribe>
  );
}
