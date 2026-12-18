'use client';
import { Button } from '@conduit/ui/components/button';
import { Input } from '@conduit/ui/components/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@conduit/ui/components/input-group';
import {
  NumberInput,
  NumberInputControl,
} from '@conduit/ui/components/number-input';
import { cn } from '@conduit/ui/lib/utils';
import { IconX } from '@tabler/icons-react';
import {
  type Column,
  type ReactTable,
  type RowData,
  Subscribe,
} from '@tanstack/react-table';
import * as React from 'react';

import { DataTableDateFilter } from '@/components/data-table/data-table-date-filter';
import { DataTableFacetedFilter } from '@/components/data-table/data-table-faceted-filter';
import { DataTableSliderFilter } from '@/components/data-table/data-table-slider-filter';
import { DataTableViewOptions } from '@/components/data-table/data-table-view-options';
import type { DataTableFeatures } from '@/lib/data-table-features';
import {
  getColumnNumberOptions,
  getColumnSelectOptions,
  getFilterVariant,
  getIsNumberRangeColumn,
} from '@/lib/data-table-utils';

const BOOLEAN_OPTIONS = [
  { label: 'True', value: 'true' },
  { label: 'False', value: 'false' },
];

interface DataTableToolbarProps<
  TData extends RowData,
> extends React.ComponentProps<'div'> {
  table: ReactTable<DataTableFeatures, TData, unknown>;
  globalFilterPlaceholder?: string;
}

export function DataTableToolbar<TData extends RowData>({
  table,
  globalFilterPlaceholder,
  children,
  className,
  ...props
}: DataTableToolbarProps<TData>) {
  const columns = React.useMemo(
    () => table.getAllLeafColumns().filter((column) => column.getCanFilter()),
    [table]
  );

  function onReset() {
    table.resetColumnFilters(true);
    table.resetJoinOperator();
    table.resetGlobalFilter(true);
  }

  return (
    <div
      data-slot="data-table-toolbar"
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
              selector={(globalFilter) => readFilterInputValue(globalFilter)}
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
        {columns.map((column) => (
          <DataTableToolbarFilter key={column.id} column={column} />
        ))}
        <table.Subscribe
          selector={(state) =>
            state.columnFilters.length > 0 || Boolean(state.globalFilter)
          }
        >
          {(isFiltered) =>
            isFiltered && (
              <Button
                aria-label="Reset filters"
                variant="outline"
                size="sm"
                onClick={onReset}
              >
                <IconX />
                Reset
              </Button>
            )
          }
        </table.Subscribe>
      </div>
      <div className="ms-auto flex items-center gap-2">
        {children}
        <DataTableViewOptions table={table} align="end" />
      </div>
    </div>
  );
}

interface DataTableToolbarFilterProps<TData extends RowData> {
  column: Column<DataTableFeatures, TData>;
}

function DataTableToolbarFilter<TData extends RowData>({
  column,
}: DataTableToolbarFilterProps<TData>) {
  const columnMeta = column.columnDef.meta;
  if (!columnMeta?.variant) return null;

  const title = columnMeta.label ?? column.id;
  const placeholder = columnMeta.placeholder ?? columnMeta.label;
  const filterVariant = getFilterVariant(columnMeta);

  switch (filterVariant) {
    case 'text':
      return (
        <DataTableFilterInput
          column={column}
          aria-label={title}
          placeholder={placeholder}
          className="w-40 text-ellipsis lg:w-56"
        />
      );

    case 'number': {
      if (getIsNumberRangeColumn(column)) {
        return <DataTableSliderFilter column={column} title={title} />;
      }

      return (
        <DataTableFilterInput
          column={column}
          aria-label={title}
          type="number"
          inputMode="numeric"
          placeholder={placeholder}
          unit={getColumnNumberOptions(columnMeta)?.unit}
          className="w-30"
        />
      );
    }

    case 'date':
      return <DataTableDateFilter column={column} title={title} multiple />;

    case 'select':
      return (
        <DataTableFacetedFilter
          column={column}
          title={title}
          options={getColumnSelectOptions(columnMeta)}
          multiple={columnMeta.multiple ?? true}
        />
      );

    case 'boolean':
      return (
        <DataTableFacetedFilter
          column={column}
          title={title}
          options={BOOLEAN_OPTIONS}
        />
      );

    default:
      return null;
  }
}

interface DataTableFilterInputProps<TData extends RowData> extends Pick<
  React.ComponentProps<'input'>,
  'type' | 'aria-label' | 'inputMode' | 'placeholder' | 'className'
> {
  column: Column<DataTableFeatures, TData>;
  unit?: string;
}

function DataTableFilterInput<TData extends RowData>({
  column,
  type = 'text',
  unit,
  className,
  ...props
}: DataTableFilterInputProps<TData>) {
  return (
    <Subscribe
      source={column.table.atoms.columnFilters}
      selector={() => column.getFilterValue()}
    >
      {(filterValue) => {
        if (type === 'number') {
          const value = readFilterInputValue(filterValue);
          const number = (
            <NumberInput
              className={unit ? 'w-full min-w-0' : className}
              value={value === '' ? null : Number(value)}
              onValueChange={(next) => column.setFilterValue(next?.toString())}
            >
              <NumberInputControl
                aria-label={props['aria-label']}
                placeholder={props.placeholder}
                className={cn('h-8', unit && 'border-0 shadow-none')}
              />
            </NumberInput>
          );
          return unit ? (
            <InputGroup className={cn('h-8', className)}>
              {number}
              <InputGroupAddon align="inline-end">
                <InputGroupText>{unit}</InputGroupText>
              </InputGroupAddon>
            </InputGroup>
          ) : (
            number
          );
        }

        const inputProps = {
          type,
          ...props,
          value: readFilterInputValue(filterValue),
          onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
            column.setFilterValue(event.target.value || undefined),
        };

        if (!unit) {
          return <Input {...inputProps} className={cn('h-8', className)} />;
        }

        return (
          <InputGroup className={cn('h-8', className)}>
            <InputGroupInput {...inputProps} className="h-8" />
            <InputGroupAddon align="inline-end">
              <InputGroupText>{unit}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
        );
      }}
    </Subscribe>
  );
}

function readFilterInputValue(value: unknown) {
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value.join(',');
  }

  return '';
}
