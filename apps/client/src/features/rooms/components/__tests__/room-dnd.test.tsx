// @vitest-environment jsdom
import type { Room } from '@conduit/contract';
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
  RoomDndSectionHandle,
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
        <RoomDndSection key={id} value={id} data-testid={`section-${id}`}>
          <RoomDndSectionHandle name={name} />
          <Group id={id} testId={`drop-${id}`} />
        </RoomDndSection>
      ))}
      <RoomDndItem
        item={item}
        preview={<span>Dragging general</span>}
        data-testid="row"
      >
        <a href="#general">general</a>
      </RoomDndItem>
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

const handle = (name: string) =>
  screen.getByRole('button', { name: `Reorder ${name}` });
const announcement = () => screen.getByRole('status').textContent;

async function pickUp(name: string) {
  fireEvent.keyDown(handle(name), { code: 'Space', key: ' ' });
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

describe('drag handles', () => {
  it('gives a handle to each section and to nothing else', () => {
    setup();

    const handles = screen.getAllByRole('button', { name: /^Reorder / });

    expect(handles.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Reorder Alpha',
      'Reorder Beta',
      'Reorder Gamma',
    ]);
    expect(screen.getAllByRole('button')).toHaveLength(3);
  });
});
