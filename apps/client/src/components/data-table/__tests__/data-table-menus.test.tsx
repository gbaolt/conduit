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
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { DataTableCommandFilterMenu } from '@/components/data-table/data-table-command-filter-menu';
import { DataTableDateFilter } from '@/components/data-table/data-table-date-filter';
import { DataTableToolbar } from '@/components/data-table/data-table-toolbar';
import { DataTableViewOptions } from '@/components/data-table/data-table-view-options';
import { useDataTable } from '@/hooks/use-data-table';
import type { DataTableFeatures } from '@/lib/data-table-features';

interface Member {
  name: string;
  age: number;
  joinedAt: number;
  active: boolean;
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
    meta: { label: 'Age', variant: 'number', unit: 'yrs' },
  },
  {
    id: 'joinedAt',
    accessorKey: 'joinedAt',
    header: 'Joined',
    enableColumnFilter: true,
    meta: { label: 'Joined', variant: 'date' },
  },
  {
    id: 'active',
    accessorKey: 'active',
    header: 'Active',
    enableColumnFilter: true,
    meta: { label: 'Active', variant: 'boolean' },
  },
];

const data: Member[] = [
  { name: 'Ada', age: 36, joinedAt: Date.UTC(2026, 0, 5), active: true },
  { name: 'Grace', age: 45, joinedAt: Date.UTC(2026, 1, 9), active: false },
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

function pressShortcutOnBody() {
  fireEvent.keyDown(document.body, { key: 'F', ctrlKey: true, shiftKey: true });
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
  window.matchMedia ??= vi.fn((media: string) => ({
    matches: media === '(max-width: 767px)' && window.innerWidth < 768,
    media,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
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
  vi.stubGlobal('innerWidth', 1440);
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

  it('focuses inside when opened from the trigger and returns focus to it', async () => {
    renderWithUrl(<Harness menu={menu} />);

    fireEvent.click(getTrigger(menu));
    await expectFocusInside(await findPopup());

    press('Escape');
    await expectClosedWithFocusOn(getTrigger(menu));
  });

  // ui-sdk leaves focus where it is when a popup is open from its first render.
  it('opens by default without taking focus, and Escape closes it', async () => {
    const triggerRef = React.createRef<HTMLButtonElement>();
    renderWithUrl(<Harness menu={menu} defaultOpen triggerRef={triggerRef} />);

    const popup = await findPopup();
    expect(popup.contains(document.activeElement)).toBe(false);
    expect(triggerRef.current).toBe(getTrigger(menu));

    press('Escape');
    await waitFor(() => expect(queryPopup()).toBeNull());
  });

  it('closes when controlled open from mount, and Escape while closed does nothing', async () => {
    const onOpenChange = vi.fn();
    renderWithUrl(
      <ControlledHarness menu={menu} initialOpen onOpenChange={onOpenChange} />
    );

    await findPopup();

    press('Escape');
    await waitFor(() => expect(queryPopup()).toBeNull());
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

    pressShortcutOnBody();
    await findPopup();

    pressShortcutOnBody();
    await waitFor(() => expect(queryPopup()).toBeNull());
  });

  it('requests each toggle from the parent when controlled', async () => {
    const onOpenChange = vi.fn();
    renderWithUrl(
      <ControlledHarness menu="command" onOpenChange={onOpenChange} />
    );

    pressShortcutOnBody();
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    await findPopup();

    pressShortcutOnBody();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    await waitFor(() => expect(queryPopup()).toBeNull());
  });
});

async function expectCenteredCalendar(popup: HTMLElement) {
  await waitFor(() =>
    expect(popup.dataset.align).toBe(
      window.innerWidth < 768 ? 'center' : 'start'
    )
  );
  expect(
    popup.classList.contains('w-fit') || popup.classList.contains('w-auto')
  ).toBe(true);
  const search = popup.querySelector('[data-slot="command-input"]');
  if (search) {
    expect(search.classList).toContain('w-0');
    expect(search.classList).toContain('flex-1');
  }
  const frame = await waitFor(() => {
    const element = popup.querySelector<HTMLElement>(
      '[data-slot="data-table-calendar"]'
    );
    expect(element).not.toBeNull();
    return element as HTMLElement;
  });
  expect(frame.classList).toContain('mx-auto');
  expect(frame.classList).toContain('w-fit');
  expect(await within(frame).findByRole('grid', {}, LAZY_LOAD)).toBeTruthy();
  expect(
    within(frame).queryByRole('status', { name: 'Loading calendar' })
  ).toBeNull();
}

function addJoinedFilter(operator: 'eq' | 'isBetween') {
  act(() => {
    table?.addColumnFilter({
      id: 'joinedAt',
      variant: 'date',
      operator,
      value: operator === 'isBetween' ? [] : '',
      filterId: `joined-${operator}`,
    });
  });
}

describe.each([1440, 390])(
  'lazy value editors at %ipx',
  { timeout: 20_000 },
  (width) => {
    beforeEach(() => vi.stubGlobal('innerWidth', width));
    it.each([true, false])(
      'centers the calendar in the toolbar date filter (range: %s)',
      async (multiple) => {
        renderWithUrl(
          <Harness>
            {(table) => (
              <DataTableDateFilter
                column={table.getColumn('joinedAt')!}
                multiple={multiple}
              />
            )}
          </Harness>
        );

        expect(screen.queryByRole('grid')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /Joined/ }));

        await expectCenteredCalendar(await findPopup());
      }
    );

    it('centers the calendar when a date field is picked in the command menu', async () => {
      renderWithUrl(<Harness menu="command" />);

      fireEvent.click(getTrigger('command'));
      const popup = await findPopup();
      expect(within(popup).queryByRole('grid')).toBeNull();
      fireEvent.click(within(popup).getByRole('option', { name: 'Joined' }));

      await expectCenteredCalendar(popup);
    });

    it.each(['eq', 'isBetween'] as const)(
      'centers the calendar in the %s date value editor',
      async (operator) => {
        renderWithUrl(<Harness menu="command" />);
        addJoinedFilter(operator);

        fireEvent.click(
          await screen.findByRole('button', { name: 'Joined date filter' })
        );

        await expectCenteredCalendar(await findPopup());
      }
    );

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
  }
);

function expectControlHeight(element: HTMLElement) {
  expect(element.classList).toContain('h-8');
  expect(element.classList).not.toContain('h-9');
}

function expectCompactSelect(element: HTMLElement) {
  expect(element.dataset.size).toBe('sm');
  expect(element.classList).toContain('data-[size=sm]:h-8');
  expect(element.classList).toContain('data-[size=sm]:rounded-none');
}

function expectIconControl(element: HTMLElement) {
  expect(element.classList).toContain('size-8');
  expect(element.classList).not.toContain('size-9');
}

function getInputGroup(input: HTMLElement) {
  return input.closest<HTMLElement>('[data-slot="input-group"]') as HTMLElement;
}

describe('sort and filter controls are 32px tall', { timeout: 20_000 }, () => {
  it('sizes the server toolbar inputs, filter triggers and reset', () => {
    renderWithUrl(<ServerToolbarHarness />);

    const search = screen.getByRole('textbox', { name: 'Search members' });
    expectControlHeight(search);
    expectControlHeight(screen.getByRole('textbox', { name: 'Name' }));
    expectControlHeight(screen.getByRole('spinbutton', { name: 'Age' }));
    expectControlHeight(
      getInputGroup(screen.getByRole('spinbutton', { name: 'Age' }))
    );
    expectControlHeight(screen.getByRole('button', { name: /Joined/ }));
    expectControlHeight(screen.getByRole('button', { name: 'View columns' }));

    fireEvent.change(search, { target: { value: 'Ada' } });
    expectControlHeight(screen.getByRole('button', { name: 'Reset filters' }));
  });

  it('sizes the slider filter trigger, inputs and clear button', async () => {
    renderWithUrl(
      <Harness>{(table) => <DataTableToolbar table={table} />}</Harness>
    );

    const trigger = screen.getByRole('button', { name: /Age/ });
    expectControlHeight(trigger);
    fireEvent.click(trigger);

    const popup = await findPopup();
    for (const input of within(popup).getAllByRole('spinbutton')) {
      expectControlHeight(input);
      expectControlHeight(getInputGroup(input));
    }

    act(() => table?.getColumn('age')?.setFilterValue([36, 40]));
    expectControlHeight(
      await within(popup).findByRole('button', { name: 'Clear Age filter' })
    );
  });

  it('sizes the date filter clear button', async () => {
    renderWithUrl(
      <Harness>
        {(table) => (
          <DataTableDateFilter column={table.getColumn('joinedAt')!} multiple />
        )}
      </Harness>
    );

    act(() =>
      table?.getColumn('joinedAt')?.setFilterValue(Date.UTC(2026, 0, 5))
    );
    fireEvent.click(screen.getByRole('button', { name: /Joined/ }));

    const popup = await findPopup();
    expectControlHeight(
      within(popup).getByRole('button', { name: 'Clear Joined filter' })
    );
  });

  it('sizes the command menu trigger, reset and filter chip controls', async () => {
    renderWithUrl(<Harness menu="command" />);
    expectControlHeight(getTrigger('command'));
    expect(getTrigger('command').classList).not.toContain('size-8');

    act(() => {
      table?.addColumnFilter({
        id: 'name',
        variant: 'text',
        operator: 'iLike',
        value: 'Ada',
        filterId: 'name-text',
      });
    });

    expectIconControl(
      await screen.findByRole('button', { name: 'Reset all filters' })
    );
    expectIconControl(getTrigger('command'));
    expectControlHeight(screen.getByRole('button', { name: 'Name' }));
    expectCompactSelect(
      screen.getByRole('combobox', { name: 'Name filter operator' })
    );
    expectControlHeight(
      screen.getByRole('textbox', { name: 'Name filter value' })
    );
    expectControlHeight(
      screen.getByRole('button', { name: 'Remove Name filter' })
    );
  });

  it('sizes boolean filter selects without rounding the chip joins', async () => {
    renderWithUrl(<Harness menu="command" />);
    act(() => {
      table?.addColumnFilter({
        id: 'active',
        variant: 'boolean',
        operator: 'eq',
        value: 'true',
        filterId: 'active-boolean',
      });
    });

    expectCompactSelect(
      await screen.findByRole('combobox', { name: 'Active filter operator' })
    );
    expectCompactSelect(
      screen.getByRole('combobox', { name: 'Active boolean filter' })
    );
  });

  it('sizes the range inputs and date value trigger in filter chips', async () => {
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
    addJoinedFilter('eq');

    expectControlHeight(
      await screen.findByRole(
        'spinbutton',
        { name: 'Age minimum value' },
        LAZY_LOAD
      )
    );
    expectControlHeight(
      screen.getByRole('spinbutton', { name: 'Age maximum value' })
    );
    expectControlHeight(
      screen.getByRole('button', { name: 'Joined date filter' })
    );
  });
});

function ServerToolbarHarness({ withCommandMenu = false }) {
  const result = useDataTable({ mode: 'server', pageCount: 1, data, columns });
  table = result.table;
  return (
    <>
      <DataTableToolbar
        table={result.table}
        globalFilterPlaceholder="Search members"
      />
      {withCommandMenu && <DataTableCommandFilterMenu table={result.table} />}
    </>
  );
}

describe('numeric filter shared by the toolbar and a chip', () => {
  function renderAt(
    searchParams: string,
    onUrlUpdate?: (search: string) => void
  ) {
    return render(
      <NuqsTestingAdapter
        searchParams={searchParams}
        onUrlUpdate={(event) => onUrlUpdate?.(event.queryString)}
      >
        <ServerToolbarHarness withCommandMenu />
      </NuqsTestingAdapter>
    );
  }

  function getToolbarAge() {
    return screen.getByRole('spinbutton', { name: 'Age' });
  }

  function getChipAge() {
    return screen.getByRole('spinbutton', { name: 'Age filter value' });
  }

  function expectAge(value: string, search: string) {
    expect(getToolbarAge()).toHaveProperty('value', value);
    expect(getChipAge()).toHaveProperty('value', value);
    expect(new URLSearchParams(search).get('age')).toBe(value);
    expect(table?.getColumn('age')?.getFilterValue()).toBe(value);
  }

  it('shows a toolbar edit in the chip once it settles', async () => {
    let search = '';
    renderAt('', (next) => {
      search = next;
    });

    fireEvent.change(getToolbarAge(), { target: { value: '2' } });
    fireEvent.change(getToolbarAge(), { target: { value: '25' } });
    fireEvent.blur(getToolbarAge());

    await waitFor(() =>
      expect(new URLSearchParams(search).get('age')).toBe('25')
    );
    expectAge('25', search);
  });

  it('shows the URL value in both controls after a hard navigation', () => {
    renderAt('?age=25');

    expectAge('25', '?age=25');
  });

  it('shows a chip edit in the toolbar', async () => {
    let search = '';
    renderAt('?age=25', (next) => {
      search = next;
    });

    fireEvent.change(getChipAge(), { target: { value: '30' } });

    await waitFor(() =>
      expect(new URLSearchParams(search).get('age')).toBe('30')
    );
    expectAge('30', search);
  });
});
