// @vitest-environment jsdom
import type { ColumnDef } from '@tanstack/react-table';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import * as React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { DataTableCommandFilterMenu } from '@/components/data-table/data-table-command-filter-menu';
import { DataTableDateFilter } from '@/components/data-table/data-table-date-filter';
import { DataTableViewOptions } from '@/components/data-table/data-table-view-options';
import { useDataTable } from '@/hooks/use-data-table';
import type { DataTableFeatures } from '@/lib/data-table-features';

interface Member {
  name: string;
  age: number;
  joinedAt: number;
}

const columns: ColumnDef<DataTableFeatures, Member>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    enableColumnFilter: true,
    meta: { label: 'Name', variant: 'text' },
  },
  {
    id: 'age',
    accessorKey: 'age',
    header: 'Age',
    enableColumnFilter: true,
    meta: { label: 'Age', variant: 'number' },
  },
  {
    id: 'joinedAt',
    accessorKey: 'joinedAt',
    header: 'Joined',
    enableColumnFilter: true,
    meta: { label: 'Joined', variant: 'date' },
  },
];

const data: Member[] = [
  { name: 'Ada', age: 36, joinedAt: Date.UTC(2026, 0, 5) },
  { name: 'Grace', age: 45, joinedAt: Date.UTC(2026, 1, 9) },
];

type Table = ReturnType<typeof useDataTable<Member>>['table'];

interface MenuProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  triggerRef?: React.Ref<HTMLButtonElement>;
}

type Menu = 'command' | 'view';

const TRIGGER_LABELS: Record<Menu, string> = {
  command: 'Open filter command menu',
  view: 'View columns',
};

let table: Table | undefined;

function Harness({
  menu,
  children,
  ...props
}: MenuProps & { menu?: Menu; children?: (table: Table) => React.ReactNode }) {
  const result = useDataTable({ mode: 'client', data, columns });
  table = result.table;
  if (children) return children(result.table);
  return menu === 'view' ? (
    <DataTableViewOptions table={result.table} {...props} />
  ) : (
    <DataTableCommandFilterMenu table={result.table} {...props} />
  );
}

function ControlledHarness({
  menu,
  initialOpen = false,
  onOpenChange,
}: {
  menu: Menu;
  initialOpen?: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [open, setOpen] = React.useState(initialOpen);
  return (
    <Harness
      menu={menu}
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        setOpen(next);
      }}
    />
  );
}

function renderWithUrl(ui: React.ReactElement) {
  return render(<NuqsTestingAdapter>{ui}</NuqsTestingAdapter>);
}

function getTrigger(menu: Menu) {
  return screen.getByRole('button', { name: TRIGGER_LABELS[menu] });
}

const LAZY_LOAD = { timeout: 15_000 };

function press(key: string, init: KeyboardEventInit = {}) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
}

// The shortcut skips editable targets, and an open menu focuses its input.
function pressShortcut(target: Element = document.body) {
  fireEvent.keyDown(target, { key: 'F', ctrlKey: true, shiftKey: true });
}

function queryPopup() {
  return document.querySelector<HTMLElement>('[data-slot$="content"]');
}

async function findPopup() {
  return waitFor(() => {
    const popup = queryPopup();
    expect(popup).not.toBeNull();
    return popup as HTMLElement;
  });
}

async function expectFocusInside(popup: HTMLElement) {
  await waitFor(() =>
    expect(popup.contains(document.activeElement)).toBe(true)
  );
}

async function expectClosedWithFocusOn(trigger: HTMLElement) {
  await waitFor(() => expect(queryPopup()).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(trigger));
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
});

afterEach(() => {
  cleanup();
  table = undefined;
});

describe.each<Menu>(['command', 'view'])('%s menu open state', (menu) => {
  it('opens and closes on its own when uncontrolled', async () => {
    const onOpenChange = vi.fn();
    renderWithUrl(<Harness menu={menu} onOpenChange={onOpenChange} />);

    expect(queryPopup()).toBeNull();
    fireEvent.click(getTrigger(menu));
    await findPopup();
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    press('Escape');
    await expectClosedWithFocusOn(getTrigger(menu));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('asks the parent to open when controlled and follows its answer', async () => {
    const onOpenChange = vi.fn();
    const view = renderWithUrl(
      <Harness menu={menu} open={false} onOpenChange={onOpenChange} />
    );

    fireEvent.click(getTrigger(menu));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(queryPopup()).toBeNull();

    view.rerender(
      <NuqsTestingAdapter>
        <Harness menu={menu} open onOpenChange={onOpenChange} />
      </NuqsTestingAdapter>
    );
    await findPopup();
  });

  it('focuses inside when open by default and returns focus to the trigger', async () => {
    const triggerRef = React.createRef<HTMLButtonElement>();
    renderWithUrl(<Harness menu={menu} defaultOpen triggerRef={triggerRef} />);

    await expectFocusInside(await findPopup());
    expect(triggerRef.current).toBe(getTrigger(menu));

    press('Escape');
    await expectClosedWithFocusOn(getTrigger(menu));
  });

  it('focuses inside when controlled open from mount, and Escape while closed does nothing', async () => {
    const onOpenChange = vi.fn();
    renderWithUrl(
      <ControlledHarness menu={menu} initialOpen onOpenChange={onOpenChange} />
    );

    await expectFocusInside(await findPopup());

    press('Escape');
    await expectClosedWithFocusOn(getTrigger(menu));
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    press('Escape');
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(queryPopup()).toBeNull();
  });
});

describe('command menu shortcut', () => {
  it('toggles the menu when uncontrolled', async () => {
    renderWithUrl(<Harness menu="command" />);

    pressShortcut();
    await findPopup();

    pressShortcut();
    await waitFor(() => expect(queryPopup()).toBeNull());
  });

  it('requests each toggle from the parent when controlled', async () => {
    const onOpenChange = vi.fn();
    renderWithUrl(
      <ControlledHarness menu="command" onOpenChange={onOpenChange} />
    );

    pressShortcut();
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    await findPopup();

    pressShortcut();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    await waitFor(() => expect(queryPopup()).toBeNull());
  });
});

describe('lazy value editors', { timeout: 20_000 }, () => {
  it('loads the calendar when the toolbar date filter opens', async () => {
    renderWithUrl(
      <Harness>
        {(table) => (
          <DataTableDateFilter column={table.getColumn('joinedAt')!} multiple />
        )}
      </Harness>
    );

    expect(screen.queryByRole('grid')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Joined/ }));

    const popup = await findPopup();
    expect(await within(popup).findByRole('grid', {}, LAZY_LOAD)).toBeTruthy();
  });

  it('loads the calendar when a date field is picked in the command menu', async () => {
    renderWithUrl(<Harness menu="command" defaultOpen />);

    const popup = await findPopup();
    expect(within(popup).queryByRole('grid')).toBeNull();
    fireEvent.click(within(popup).getByRole('option', { name: 'Joined' }));

    expect(await within(popup).findByRole('grid', {}, LAZY_LOAD)).toBeTruthy();
  });

  it('loads the range inputs for a between filter', async () => {
    renderWithUrl(<Harness menu="command" />);

    act(() => {
      table?.addColumnFilter({
        id: 'age',
        variant: 'number',
        operator: 'isBetween',
        value: ['30', '40'],
        filterId: 'age-range',
      });
    });

    const min = await screen.findByRole(
      'spinbutton',
      { name: 'Age minimum value' },
      LAZY_LOAD
    );
    const max = screen.getByRole('spinbutton', { name: 'Age maximum value' });
    expect(min).toHaveProperty('value', '30');
    expect(max).toHaveProperty('value', '40');
  });
});
