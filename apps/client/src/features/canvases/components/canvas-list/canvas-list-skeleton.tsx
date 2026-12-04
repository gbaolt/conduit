'use client';

import { Skeleton } from '@conduit/ui/components/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@conduit/ui/components/table';
import { cn } from '@conduit/ui/lib/utils';
import type { ReactNode } from 'react';

import { CANVAS_TABLE_CLASS, getCanvasListColumns } from './canvas-list-table';

const SKELETON_WIDTHS = ['w-56', 'w-40', 'w-64', 'w-32', 'w-48'];
const SKELETON_COLUMNS = getCanvasListColumns(() => {});
const SKELETON_CELLS: Record<string, (width: string) => ReactNode> = {
  title: (width) => (
    <>
      <div className="flex h-7 items-center gap-2">
        <Skeleton className="size-4" />
        <Skeleton className={cn('h-4', width)} />
      </div>
      <div className="flex h-4 items-center sm:hidden">
        <Skeleton className="h-3 w-20" />
      </div>
    </>
  ),
  place: () => <Skeleton className="h-4 w-24" />,
  updatedBy: () => <Skeleton className="h-4 w-20" />,
  updatedAt: () => <Skeleton className="ml-auto h-4 w-12" />,
  actions: () => <div className="size-8" />,
};

export function CanvasListSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading canvases"
      className={CANVAS_TABLE_CLASS}
    >
      <div className="overflow-hidden rounded-md border">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {SKELETON_COLUMNS.map((column) => (
                <TableHead
                  key={column.id}
                  className={cn('overflow-hidden', column.meta?.className)}
                  style={{ width: column.size }}
                >
                  {typeof column.header === 'string' ? (
                    column.header
                  ) : (
                    <span className="sr-only">Actions</span>
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {SKELETON_WIDTHS.map((width) => (
              <TableRow key={width} className="hover:bg-transparent">
                {SKELETON_COLUMNS.map((column) => (
                  <TableCell
                    key={column.id}
                    className={cn('overflow-hidden', column.meta?.className)}
                  >
                    {SKELETON_CELLS[column.id ?? '']?.(width)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
