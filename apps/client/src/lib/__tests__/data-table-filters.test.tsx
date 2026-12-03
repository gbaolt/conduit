import { type ColumnDef, useTable } from '@tanstack/react-table';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  type DataTableFeatures,
  dataTableFeatures,
} from '@/lib/data-table-features';
import type {
  ColumnFilterItem,
  FilterOperator,
  FilterVariant,
  JoinOperator,
} from '@/lib/data-table-types';

interface Member {
  name: string;
  role: string;
  joinedAt: string;
}

const members: Member[] = [
  { name: 'Ada Lovelace', role: 'owner', joinedAt: '2026-01-05' },
  { name: 'Grace Hopper', role: 'admin', joinedAt: '2026-02-10' },
  { name: 'Alan Turing', role: 'member', joinedAt: '2026-03-15' },
  { name: 'Linus Torvalds', role: 'member', joinedAt: '2026-04-20' },
];

const columns: ColumnDef<DataTableFeatures, Member>[] = [
  { id: 'name', accessorKey: 'name', meta: { variant: 'text' } },
  { id: 'role', accessorKey: 'role', meta: { variant: 'select' } },
  { id: 'joinedAt', accessorKey: 'joinedAt', meta: { variant: 'date' } },
];

function filter(
  id: keyof Member,
  variant: FilterVariant,
  operator: FilterOperator,
  value: string | string[]
): ColumnFilterItem {
  return { id, variant, operator, value, filterId: `${id}-${operator}` };
}

function visibleNames(
  columnFilters: ColumnFilterItem[],
  joinOperator: JoinOperator = 'and'
) {
  let names: string[] = [];
  function Probe() {
    const table = useTable({
      features: dataTableFeatures,
      columns,
      data: members,
      state: { columnFilters, joinOperator },
    });
    names = table.getFilteredRowModel().rows.map((row) => row.original.name);
    return null;
  }
  renderToString(<Probe />);
  return names;
}

describe('dataTableFilterFn', () => {
  it('keeps rows whose select value is in the list', () => {
    expect(
      visibleNames([filter('role', 'select', 'inArray', ['owner', 'admin'])])
    ).toEqual(['Ada Lovelace', 'Grace Hopper']);
  });

  it('drops rows whose select value is in the list', () => {
    expect(
      visibleNames([filter('role', 'select', 'notInArray', ['member'])])
    ).toEqual(['Ada Lovelace', 'Grace Hopper']);
  });

  it('keeps rows dated between two days, inclusive', () => {
    expect(
      visibleNames([
        filter('joinedAt', 'date', 'isBetween', ['2026-02-10', '2026-03-15']),
      ])
    ).toEqual(['Grace Hopper', 'Alan Turing']);
  });

  it('keeps rows dated before a day', () => {
    expect(
      visibleNames([filter('joinedAt', 'date', 'lt', '2026-02-10')])
    ).toEqual(['Ada Lovelace']);
  });

  it('keeps rows dated after a day', () => {
    expect(
      visibleNames([filter('joinedAt', 'date', 'gt', '2026-03-15')])
    ).toEqual(['Linus Torvalds']);
  });

  it('matches text case-insensitively', () => {
    expect(visibleNames([filter('name', 'text', 'iLike', 'TUR')])).toEqual([
      'Alan Turing',
    ]);
  });

  it('combines filters with the join operator', () => {
    const filters = [
      filter('role', 'select', 'inArray', ['owner']),
      filter('name', 'text', 'iLike', 'linus'),
    ];
    expect(visibleNames(filters, 'and')).toEqual([]);
    expect(visibleNames(filters, 'or')).toEqual([
      'Ada Lovelace',
      'Linus Torvalds',
    ]);
  });
});
