'use client';

import {
  NumberInput,
  NumberInputControl,
} from '@conduit/ui/components/number-input';
import { cn } from '@conduit/ui/lib/utils';
import type { Column, RowData } from '@tanstack/react-table';
import * as React from 'react';

import type { DataTableFeatures } from '@/lib/data-table-features';
import type { ColumnFilterItem } from '@/lib/data-table-types';
import {
  getColumnNumberOptions,
  getRangeFilterBounds,
  getValidRangeFilterBounds,
} from '@/lib/data-table-utils';

const INVALID_RING_DELAY_MS = 500;

interface DataTableRangeFilterProps<
  TData extends RowData,
> extends React.ComponentProps<'div'> {
  filter: ColumnFilterItem;
  column: Column<DataTableFeatures, TData>;
  inputId: string;
  onFilterUpdate: (
    filterId: string,
    updates: Partial<Omit<ColumnFilterItem, 'filterId'>>
  ) => void;
}

export function DataTableRangeFilter<TData extends RowData>({
  filter,
  column,
  inputId,
  onFilterUpdate,
  onBlur,
  className,
  ...props
}: DataTableRangeFilterProps<TData>) {
  const meta = column.columnDef.meta;
  const bounds = getColumnNumberOptions(meta);

  const [startValue, endValue] = getRangeFilterValues(filter.value).map(
    getInputValue
  );
  const [drafts, setDrafts] = React.useState<[string | null, string | null]>([
    null,
    null,
  ]);
  const [startInput, endInput] = getInputValues(drafts);
  const [showInvalid, setShowInvalid] = React.useState(false);
  const invalidTimeout = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(invalidTimeout.current), []);

  function onInvalidChange(isInvalid: boolean) {
    clearTimeout(invalidTimeout.current);
    if (!isInvalid) {
      setShowInvalid(false);
      return;
    }
    if (showInvalid) return;
    invalidTimeout.current = setTimeout(
      () => setShowInvalid(true),
      INVALID_RING_DELAY_MS
    );
  }

  function getInputValues(
    nextDrafts: [string | null, string | null]
  ): [string, string] {
    return [nextDrafts[0] ?? startValue ?? '', nextDrafts[1] ?? endValue ?? ''];
  }

  function onBoundsUpdate([start, end]: [
    number | undefined,
    number | undefined,
  ]) {
    onFilterUpdate(filter.filterId, {
      value: [start?.toString() ?? '', end?.toString() ?? ''],
    });
  }

  function onDraftChange(index: 0 | 1, value: string) {
    const nextDrafts: [string | null, string | null] =
      index === 0 ? [value, drafts[1]] : [drafts[0], value];
    setDrafts(nextDrafts);

    const nextBounds = getValidRangeFilterBounds(getInputValues(nextDrafts));
    if (nextBounds) onBoundsUpdate(nextBounds);
    onInvalidChange(!nextBounds);
  }

  function onDraftCommit() {
    if (drafts[0] === null && drafts[1] === null) return;

    onBoundsUpdate(getRangeFilterBounds([startInput, endInput]));
    setDrafts([null, null]);
    onInvalidChange(false);
  }

  function onContainerBlur(event: React.FocusEvent<HTMLDivElement>) {
    onBlur?.(event);
    if (
      event.relatedTarget instanceof Element &&
      event.currentTarget.contains(event.relatedTarget)
    )
      return;
    onDraftCommit();
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') onDraftCommit();
  }

  return (
    <div
      data-slot="data-table-range-filter"
      className={cn('flex w-full items-center gap-2', className)}
      {...props}
      onBlur={onContainerBlur}
    >
      <NumberInput
        className="w-full min-w-0"
        value={startInput === '' ? null : Number(startInput)}
        onValueChange={(value) => onDraftChange(0, value?.toString() ?? '')}
      >
        <NumberInputControl
          id={`${inputId}-min`}
          aria-label={`${meta?.label} minimum value`}
          aria-invalid={(showInvalid && drafts[0] !== null) || undefined}
          data-slot="data-table-range-filter-min"
          placeholder={bounds?.min?.toString() ?? 'Min'}
          className="h-8 w-full min-w-20"
          onKeyDown={onInputKeyDown}
        />
      </NumberInput>
      <span
        data-slot="data-table-range-filter-separator"
        className="text-muted-foreground shrink-0 text-sm"
      >
        to
      </span>
      <NumberInput
        className="w-full min-w-0"
        value={endInput === '' ? null : Number(endInput)}
        onValueChange={(value) => onDraftChange(1, value?.toString() ?? '')}
      >
        <NumberInputControl
          id={`${inputId}-max`}
          aria-label={`${meta?.label} maximum value`}
          aria-invalid={(showInvalid && drafts[1] !== null) || undefined}
          data-slot="data-table-range-filter-max"
          placeholder={bounds?.max?.toString() ?? 'Max'}
          className="h-8 w-full min-w-20"
          onKeyDown={onInputKeyDown}
        />
      </NumberInput>
    </div>
  );
}

function getRangeFilterValues(value: string | string[]): [string, string] {
  if (Array.isArray(value)) return [value[0] ?? '', value[1] ?? ''];
  return [value, ''];
}

function getInputValue(value: string) {
  return value === '' || Number.isNaN(Number(value)) ? '' : value;
}
