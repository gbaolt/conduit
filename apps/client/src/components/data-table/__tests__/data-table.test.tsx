import { type ColumnDef, useTable } from '@tanstack/react-table';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DataTable } from '@/components/data-table/data-table';
import {
  type DataTableFeatures,
  dataTableFeatures,
} from '@/lib/data-table-features';

interface Member {
  name: string;
  email: string;
}

const members: Member[] = [
  { name: 'Ada Lovelace', email: 'ada@example.com' },
  { name: 'Grace Hopper', email: 'grace@example.com' },
];

const columns: ColumnDef<DataTableFeatures, Member>[] = [
  { id: 'name', accessorKey: 'name', header: 'Name' },
  {
    id: 'email',
    accessorKey: 'email',
    header: 'Email',
    meta: { className: 'hidden sm:table-cell' },
  },
];

function renderTable(props: { pagination?: boolean }, data = members) {
  function Members() {
    const table = useTable({
      features: dataTableFeatures,
      columns,
      data,
    });
    return <DataTable table={table} aria-label="Members" {...props} />;
  }
  return renderToStaticMarkup(<Members />);
}

function textOfCellsWithClass(
  html: string,
  tag: 'th' | 'td',
  className: string
) {
  const cell = new RegExp(`<${tag}\\b([^>]*)>(.*?)</${tag}>`, 'gs');
  return [...html.matchAll(cell)]
    .filter(([, attributes = '']) =>
      /class="([^"]*)"/.exec(attributes)?.[1]?.split(' ').includes(className)
    )
    .map(([, , inner = '']) => inner.replaceAll(/<[^>]+>/g, ''));
}

describe('DataTable', () => {
  it("applies a column's meta.className to its header and body cells", () => {
    const html = renderTable({});
    expect(textOfCellsWithClass(html, 'th', 'hidden')).toEqual(['Email']);
    expect(textOfCellsWithClass(html, 'td', 'hidden')).toEqual([
      'ada@example.com',
      'grace@example.com',
    ]);
  });

  it('renders pagination by default and hides it when pagination is false', () => {
    expect(renderTable({})).toContain('data-slot="data-table-pagination"');
    expect(renderTable({ pagination: false })).not.toContain(
      'data-slot="data-table-pagination"'
    );
  });

  it('renders every row when pagination is false', () => {
    const many = Array.from({ length: 15 }, (_, index) => ({
      name: `Member ${index + 1}`,
      email: `member${index + 1}@example.com`,
    }));
    const bodyRows = (html: string) =>
      textOfCellsWithClass(html, 'td', 'hidden').length;

    expect(bodyRows(renderTable({}, many))).toBe(10);
    expect(bodyRows(renderTable({ pagination: false }, many))).toBe(15);
  });
});
