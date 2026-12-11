// @vitest-environment jsdom
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@conduit/ui/components/dialog';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  canvas,
  folder,
  link,
  tabsState,
} from '../../../lib/__tests__/fixtures';
import { type RoomTabRow, roomTabRows } from '../../../lib/room-tab-rows';
import { type ManageTabsEdit, ManageTabsList } from '../manage-tabs-list';

const rows = roomTabRows(
  tabsState({
    layout: { order: [], hidden: ['link:l1'] },
    folders: [folder('f1', 'Specs')],
    bookmarks: [link('l1', { title: 'Roadmap' })],
  }),
  [canvas('c1', { title: 'Plan' })]
);

function setup(edit: ManageTabsEdit | null) {
  render(<ManageTabsList rows={rows} edit={edit} />);
}

function editSpies() {
  return {
    reorder: vi.fn<(rows: RoomTabRow[]) => void>(),
    toggleHidden: vi.fn<(row: RoomTabRow) => void>(),
    remove: vi.fn<(row: RoomTabRow) => void>(),
  };
}

const rowOf = (name: string) => {
  const row = screen.getByText(name).closest('[data-tab]');
  if (!(row instanceof HTMLElement)) throw new Error(`No row ${name}`);
  return within(row);
};

// dnd-kit measures, announces and attaches its key listener on timers, so let them run.
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

beforeAll(() => {
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
});

beforeEach(() => {
  // jsdom lays nothing out, so each row is a 40px band in list order, inside one box that holds them all.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function getBoundingClientRect(this: Element) {
      const index = rows.findIndex(
        (row) => row.key === this.getAttribute('data-tab')
      );
      const top = index < 0 ? 0 : index * 40;
      const height = index < 0 ? rows.length * 40 : 40;
      return {
        x: 0,
        y: top,
        top,
        left: 0,
        width: 300,
        height,
        right: 300,
        bottom: top + height,
        toJSON: () => ({}),
      };
    }
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ManageTabsList', () => {
  it('shows every tab in order, with a Hidden label on hidden ones', () => {
    setup(editSpies());

    const names = Array.from(document.querySelectorAll('[data-tab]')).map(
      (row) => row.querySelector('p')?.textContent
    );
    expect(names).toEqual([
      'Messages',
      'Files & links',
      'Plan',
      'Specs',
      'Roadmap',
    ]);
    expect(rowOf('Roadmap').getByText('Hidden')).toBeTruthy();
    expect(rowOf('Plan').queryByText('Hidden')).toBeNull();
  });

  it('gives Messages no handle, hide, or delete', () => {
    setup(editSpies());

    expect(rowOf('Messages').queryAllByRole('button')).toHaveLength(0);
  });

  it('lets Files & links be hidden but not deleted', () => {
    setup(editSpies());

    const files = rowOf('Files & links');
    expect(
      files.getByRole('button', { name: 'Hide Files & links' })
    ).toBeTruthy();
    expect(files.queryByRole('button', { name: /Delete/ })).toBeNull();
  });

  it('restores a hidden tab from its eye toggle, and asks to delete from the trash', () => {
    const edit = editSpies();
    setup(edit);

    fireEvent.click(screen.getByRole('button', { name: 'Show Roadmap' }));
    expect(edit.toggleHidden).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'link:l1', hidden: true })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete Specs' }));
    expect(edit.remove).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'folder:f1' })
    );
  });

  it('moves a tab down by keyboard and keeps Messages first', async () => {
    const edit = editSpies();
    setup(edit);

    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Plan' }), {
      code: 'Space',
      key: ' ',
    });
    await settle();
    fireEvent.keyDown(document, { code: 'ArrowDown', key: 'ArrowDown' });
    await settle();
    fireEvent.keyDown(document, { code: 'Space', key: ' ' });
    await settle();

    expect(edit.reorder).toHaveBeenCalledTimes(1);
    expect(edit.reorder.mock.calls[0]?.[0].map((row) => row.key)).toEqual([
      'messages',
      'files',
      'folder:f1',
      'canvas:c1',
      'link:l1',
    ]);
  });

  it('moves a tab by keyboard inside a dialog, and Escape cancels without closing it', async () => {
    const edit = editSpies();
    const onOpenChange = vi.fn<(open: boolean) => void>();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>Tabs</DialogTitle>
          <ManageTabsList rows={rows} edit={edit} />
        </DialogContent>
      </Dialog>
    );
    // Real keys go to the focused handle, so the dialog's popup sees them on their way to the document.
    const press = async (code: string, key: string) => {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Move Plan' }), {
        code,
        key,
      });
      await settle();
    };

    await press('Space', ' ');
    await press('Escape', 'Escape');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(edit.reorder).not.toHaveBeenCalled();

    await press('Space', ' ');
    await press('ArrowDown', 'ArrowDown');
    await press('Space', ' ');
    expect(edit.reorder.mock.calls[0]?.[0].map((row) => row.key)).toEqual([
      'messages',
      'files',
      'folder:f1',
      'canvas:c1',
      'link:l1',
    ]);
  });

  it('shows no controls to a viewer who may not edit tabs', () => {
    setup(null);

    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByText('Hidden')).toBeTruthy();
  });
});
