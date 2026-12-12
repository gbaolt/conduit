// @vitest-environment jsdom
import type { Room } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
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

import type { SidebarItem } from '../../lib/sidebar-groups';
import {
  RoomDnd,
  RoomDndItem,
  RoomDndSection,
  useRoomDndDrop,
} from '../room-dnd';

const SECTIONS = [
  { id: 'a', name: 'Alpha' },
  { id: 'b', name: 'Beta' },
  { id: 'c', name: 'Gamma' },
];

const room: Room = {
  id: 'general',
  organizationId: 'o1',
  kind: 'channel',
  name: 'general',
  topic: null,
  description: null,
  visibility: 'public',
  permissions: {
    post: 'everyone',
    reply: 'everyone',
    mentionEveryone: 'everyone',
    tabs: 'everyone',
  },
  isDefault: false,
  archivedAt: null,
  memberCount: 1,
  createdById: null,
  createdAt: new Date(0),
  archivedByName: null,
  membership: {
    role: 'member',
    starredAt: null,
    sectionId: null,
    notify: null,
    mutedAt: null,
    closedAt: null,
  },
};
const item: SidebarItem = { kind: 'channel', id: room.id, channel: room };

// jsdom lays nothing out, so each test id gets a fixed box. Every group and section is one 50px band, 50px apart.
const TOPS: Record<string, number> = {
  'group-starred': 0,
  'section-a': 100,
  'drop-a': 100,
  'section-b': 200,
  'drop-b': 200,
  'section-c': 300,
  'drop-c': 300,
  row: 400,
};
const HEIGHTS: Record<string, number> = { row: 30 };

function rectOf(top: number, height: number): DOMRect {
  return {
    x: 0,
    y: top,
    top,
    left: 0,
    width: 200,
    height,
    right: 200,
    bottom: top + height,
    toJSON: () => ({}),
  };
}

function Group({ id, testId }: { id: string; testId: string }) {
  const { ref } = useRoomDndDrop(id);
  return <div ref={ref} data-testid={testId} />;
}

function Harness({
  onSectionsChange,
  accepts,
  onDrop,
}: {
  onSectionsChange: (sectionIds: string[]) => void;
  accepts: (item: SidebarItem, groupId: string) => boolean;
  onDrop: (item: SidebarItem, groupId: string) => void;
}) {
  return (
    <RoomDnd
      sections={SECTIONS}
      onSectionsChange={onSectionsChange}
      accepts={accepts}
      onDrop={onDrop}
    >
      <Group id="starred" testId="group-starred" />
      {SECTIONS.map(({ id, name }) => (
        <RoomDndSection
          key={id}
          value={id}
          role="group"
          aria-label={name}
          data-testid={`section-${id}`}
        >
          {/* Stands in for RoomGroupActions, whose buttons open menus. */}
          <div data-room-dnd-skip="">
            <Button aria-haspopup="menu">More actions for {name}</Button>
          </div>
          <Group id={id} testId={`drop-${id}`} />
          {/* The row sits inside a section, so a press on it must drag the row, not the section. */}
          {id === 'c' && (
            <RoomDndItem
              item={item}
              preview={<span>Dragging general</span>}
              data-testid="row"
            >
              <a href="#general">general</a>
            </RoomDndItem>
          )}
        </RoomDndSection>
      ))}
    </RoomDnd>
  );
}

function setup({ accepted = true } = {}) {
  const onSectionsChange = vi.fn<(sectionIds: string[]) => void>();
  const onDrop = vi.fn<(item: SidebarItem, groupId: string) => void>();
  const accepts = vi.fn<(item: SidebarItem, groupId: string) => boolean>(
    () => accepted
  );
  render(
    <Harness
      onSectionsChange={onSectionsChange}
      accepts={accepts}
      onDrop={onDrop}
    />
  );
  return { onSectionsChange, onDrop, accepts };
}

// dnd-kit measures, announces and attaches its key listener on timers, so let them run.
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

const section = (name: string) => screen.getByRole('group', { name });
const announcement = () => screen.getByRole('status').textContent;

async function pickUp(name: string) {
  fireEvent.keyDown(section(name), { code: 'Space', key: ' ' });
  await settle();
}

const press = async (code: string) => {
  fireEvent.keyDown(document, { code, key: code });
  await settle();
};

beforeAll(() => {
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
});

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function getBoundingClientRect(this: Element) {
      const testId = this.getAttribute('data-testid');
      const top = testId === null ? undefined : TOPS[testId];
      return top === undefined
        ? rectOf(0, 0)
        : rectOf(top, HEIGHTS[testId ?? ''] ?? 50);
    }
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('section reorder by keyboard', () => {
  it('moves the grabbed section down one place and announces pick up and drop', async () => {
    const { onSectionsChange } = setup();

    await pickUp('Beta');
    expect(announcement()).toContain('Grabbed Beta');

    await press('ArrowDown');
    expect(onSectionsChange).not.toHaveBeenCalled();

    await press('Space');
    expect(announcement()).toContain('Dropped Beta');
    expect(onSectionsChange).toHaveBeenCalledTimes(1);
    expect(onSectionsChange).toHaveBeenCalledWith(['a', 'c', 'b']);
  });

  it('puts the section back when Escape cancels the move', async () => {
    const { onSectionsChange } = setup();

    await pickUp('Beta');
    await press('ArrowDown');
    await press('Escape');

    expect(announcement()).toContain('Cancelled');
    expect(onSectionsChange).not.toHaveBeenCalled();
  });
});

describe('row drop on a group', () => {
  const dragRowTo = async (y: number) => {
    const link = screen.getByRole('link', { name: 'general' });
    fireEvent.mouseDown(link, { button: 0, clientX: 10, clientY: 415 });
    // The first move past 6px only starts the drag. The next one carries it to the group.
    fireEvent.mouseMove(document, { clientX: 10, clientY: 405 });
    await settle();
    fireEvent.mouseMove(document, { clientX: 10, clientY: y });
    await settle();
  };

  it('drops the row on the group under the pointer when the group accepts it', async () => {
    const { onDrop, accepts } = setup({ accepted: true });

    await dragRowTo(25);
    expect(screen.getByText('Dragging general')).toBeTruthy();
    fireEvent.mouseUp(document, { clientX: 10, clientY: 25 });
    await settle();

    expect(accepts).toHaveBeenCalledWith(item, 'starred');
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith(item, 'starred');
  });

  it('does not drop the row on a group that refuses it', async () => {
    const { onDrop, accepts } = setup({ accepted: false });

    await dragRowTo(25);
    fireEvent.mouseUp(document, { clientX: 10, clientY: 25 });
    await settle();

    expect(accepts).toHaveBeenCalledWith(item, 'starred');
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('treats a press that moves less than 6px as a click on the link', async () => {
    const { onDrop } = setup();
    const link = screen.getByRole('link', { name: 'general' });

    fireEvent.mouseDown(link, { button: 0, clientX: 10, clientY: 415 });
    fireEvent.mouseMove(document, { clientX: 13, clientY: 417 });
    await settle();
    expect(screen.queryByText('Dragging general')).toBeNull();
    fireEvent.mouseUp(document, { clientX: 13, clientY: 417 });
    await settle();

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);

    expect(onDrop).not.toHaveBeenCalled();
    expect(click.defaultPrevented).toBe(false);
  });
});

describe('whole section as the drag trigger', () => {
  it('renders no grip and keeps each section a focusable group', () => {
    setup();

    expect(screen.queryByRole('button', { name: /^Reorder / })).toBeNull();
    expect(SECTIONS.map(({ name }) => section(name).tabIndex)).toEqual([
      0, 0, 0,
    ]);
  });

  it('does not start a section move from Space on a link inside it', async () => {
    const { onSectionsChange } = setup();

    fireEvent.keyDown(screen.getByRole('link', { name: 'general' }), {
      code: 'Space',
      key: ' ',
    });
    await settle();

    expect(announcement()).not.toContain('Grabbed');
    expect(onSectionsChange).not.toHaveBeenCalled();
  });

  const pressAndSlide = async (target: Element, y: number) => {
    fireEvent.mouseDown(target, { button: 0, clientX: 10, clientY: 220 });
    fireEvent.mouseMove(document, { clientX: 10, clientY: 230 });
    await settle();
    fireEvent.mouseMove(document, { clientX: 10, clientY: y });
    await settle();
  };

  it('moves a section dragged by its body with the mouse', async () => {
    const { onSectionsChange } = setup();

    await pressAndSlide(section('Beta'), 320);
    expect(announcement()).toContain('Beta, position 3 of 3');
    expect(section('Beta').hasAttribute('aria-pressed')).toBe(false);
    fireEvent.mouseUp(document, { clientX: 10, clientY: 320 });
    await settle();

    expect(onSectionsChange).toHaveBeenCalledWith(['a', 'c', 'b']);
  });

  it('leaves a press that slides off a menu button to the menu', async () => {
    const { onSectionsChange } = setup();

    await pressAndSlide(
      screen.getByRole('button', { name: 'More actions for Beta' }),
      320
    );
    fireEvent.mouseUp(document, { clientX: 10, clientY: 320 });
    await settle();

    expect(announcement()).not.toContain('Grabbed');
    expect(onSectionsChange).not.toHaveBeenCalled();
  });

  // The TouchSensor waits 250ms before it picks anything up.
  const holdTouch = async (target: Element) => {
    fireEvent.touchStart(target, {
      touches: [{ clientX: 10, clientY: 320 }],
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
  };

  it('picks the section up on a touch long-press outside its rows', async () => {
    const { onSectionsChange } = setup();

    await holdTouch(section('Gamma'));
    expect(announcement()).toContain('Grabbed Gamma');
    // Touch events stay on the element the touch started on.
    fireEvent.touchMove(section('Gamma'), {
      touches: [{ clientX: 10, clientY: 120 }],
    });
    await settle();
    fireEvent.touchEnd(section('Gamma'), {
      changedTouches: [{ clientX: 10, clientY: 120 }],
    });
    await settle();

    expect(announcement()).toContain('Dropped Gamma');
    expect(onSectionsChange).toHaveBeenCalledWith(['c', 'a', 'b']);
  });

  it('leaves a touch long-press on a row to the row menu', async () => {
    setup();

    await holdTouch(screen.getByRole('link', { name: 'general' }));

    expect(announcement()).not.toContain('Grabbed');
  });
});
