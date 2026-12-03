import type { ColumnDef } from '@tanstack/react-table';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DataTable } from '@/components/data-table/data-table';
import { useDataTable } from '@/hooks/use-data-table';
import type { DataTableFeatures } from '@/lib/data-table-features';

interface Member {
  name: string;
  email: string;
}

const columns: ColumnDef<DataTableFeatures, Member>[] = [
  { id: 'name', accessorKey: 'name', header: 'Name' },
  {
    id: 'email',
    accessorKey: 'email',
    header: 'Email',
    meta: { className: 'hidden sm:table-cell' },
  },
];

function membersOf(count: number): Member[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `Member ${index + 1}`,
    email: `member${index + 1}@example.com`,
  }));
}

interface Rendered {
  html: string;
  pageRows: number;
}

function renderTable(data: Member[], pagination?: boolean): Rendered {
  let pageRows = 0;
  function Members() {
    const { table } = useDataTable({
      mode: 'client',
      data,
      columns,
      pagination,
    });
    pageRows = table.getPaginatedRowModel().rows.length;
    return <DataTable table={table} aria-label="Members" />;
  }
  const html = renderToStaticMarkup(
    <NuqsTestingAdapter>
      <Members />
    </NuqsTestingAdapter>
  );
  return { html, pageRows };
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
    const { html } = renderTable(membersOf(2));

    expect(textOfCellsWithClass(html, 'th', 'hidden')).toEqual(['Email']);
    expect(textOfCellsWithClass(html, 'td', 'hidden')).toEqual([
      'member1@example.com',
      'member2@example.com',
    ]);
  });

  it('pages rows and shows the pagination bar by default', () => {
    const { html, pageRows } = renderTable(membersOf(15));

    expect(textOfCellsWithClass(html, 'td', 'hidden')).toHaveLength(10);
    expect(pageRows).toBe(10);
    expect(html).toContain('data-slot="data-table-pagination"');
  });

  it('keeps every row on one page when pagination is off', () => {
    const { html, pageRows } = renderTable(membersOf(15), false);

    expect(textOfCellsWithClass(html, 'td', 'hidden')).toHaveLength(15);
    expect(pageRows).toBe(15);
    expect(html).not.toContain('data-slot="data-table-pagination"');
  });
});
