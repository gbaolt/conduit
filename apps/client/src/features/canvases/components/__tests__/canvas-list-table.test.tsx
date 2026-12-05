import type { Canvas } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Children, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface CapturedMenu {
  label: string;
  items: { label: string; onClick?: () => void }[];
}

const { capturedMenus, activeMenu } = vi.hoisted(() => ({
  capturedMenus: [] as CapturedMenu[],
  activeMenu: { current: null as CapturedMenu | null },
}));

function extractText(node: ReactNode): string {
  let result = '';
  Children.forEach(node, (child) => {
    if (typeof child === 'string' || typeof child === 'number') {
      result += String(child);
    } else if (isValidElement<{ children?: ReactNode }>(child)) {
      result += extractText(child.props.children);
    }
  });
  return result.trim();
}

vi.mock('@conduit/ui/components/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => {
    const menu: CapturedMenu = { label: '', items: [] };
    capturedMenus.push(menu);
    activeMenu.current = menu;
    return <div data-slot="dropdown-menu">{children}</div>;
  },
  DropdownMenuTrigger: ({
    render,
    children,
  }: {
    render?: ReactNode;
    children?: ReactNode;
  }) => {
    if (
      activeMenu.current &&
      isValidElement<{ 'aria-label'?: string }>(render) &&
      render.props['aria-label']
    ) {
      activeMenu.current.label = render.props['aria-label'];
    }
    return <span>{children}</span>;
  },
  DropdownMenuContent: ({ children }: { children: ReactNode }) => (
    <div role="menu">{children}</div>
  ),
  DropdownMenuItem: ({
    children,
    onClick,
  }: {
    children: ReactNode;
    onClick?: () => void;
  }) => {
    const label = extractText(children);
    activeMenu.current?.items.push({ label, onClick });
    return <div role="menuitem">{children}</div>;
  },
  DropdownMenuSeparator: () => <hr />,
}));

vi.mock('@/lib/orpc', () => {
  const procedure = (name: string) => ({
    key: ({ input }: { input: unknown }) => ['canvases', name, input],
    queryOptions: ({ input }: { input: unknown }) => ({
      queryKey: ['canvases', name, input],
    }),
  });
  return {
    client: {},
    orpc: {
      canvases: new Proxy({}, { get: (_, name: string) => procedure(name) }),
    },
  };
});

import {
  CanvasListTable,
  type OpenDialog,
} from '../canvas-list/canvas-list-table';

function makeCanvas(overrides: Partial<Canvas> = {}): Canvas {
  return {
    id: 'canvas-1',
    organizationId: 'org-1',
    roomId: null,
    roomKind: null,
    roomName: null,
    title: 'Roadmap',
    icon: null,
    coverPreset: null,
    createdById: 'user-1',
    updatedByName: 'Mai Tran',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    updatedAt: new Date('2026-12-02T10:00:00Z'),
    access: {
      edit: true,
      comment: true,
      manageSharing: true,
      delete: true,
    },
    ...overrides,
  };
}

function renderList(canvases: Canvas[], onOpenDialog: OpenDialog = vi.fn()) {
  const queryClient = new QueryClient();
  const html = renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <CanvasListTable canvases={canvases} onOpenDialog={onOpenDialog} />
    </QueryClientProvider>
  );
  return { html, menus: [...capturedMenus] };
}

beforeEach(() => {
  capturedMenus.length = 0;
  activeMenu.current = null;
});

describe('CanvasListTable', () => {
  it('omits Share for a channel canvas row', () => {
    const channelCanvas = makeCanvas({
      id: 'channel-canvas',
      title: 'Channel notes',
      roomId: 'room-1',
      roomKind: 'channel',
      roomName: 'general',
    });

    const { html, menus } = renderList([channelCanvas]);

    expect(html).not.toContain('data-slot="data-table-pagination"');
    expect(menus).toHaveLength(1);
    expect(menus[0]?.items.map((item) => item.label)).toEqual([
      'Copy link',
      'Delete canvas',
    ]);
  });

  it('omits Delete canvas for a viewer without access.delete', () => {
    const viewerCanvas = makeCanvas({
      id: 'viewer-canvas',
      title: 'Shared doc',
      access: {
        edit: false,
        comment: true,
        manageSharing: false,
        delete: false,
      },
    });

    const { menus } = renderList([viewerCanvas]);

    expect(menus).toHaveLength(1);
    expect(menus[0]?.items.map((item) => item.label)).toEqual(['Copy link']);
  });

  it('opens the delete dialog for that canvas when Delete canvas is chosen', () => {
    const first = makeCanvas({ id: 'c-1', title: 'First canvas' });
    const second = makeCanvas({ id: 'c-2', title: 'Second canvas' });
    const onOpenDialog = vi.fn<OpenDialog>();

    const { menus } = renderList([first, second], onOpenDialog);

    const secondMenu = menus[1];
    expect(secondMenu?.items.map((item) => item.label)).toEqual([
      'Copy link',
      'Share',
      'Delete canvas',
    ]);

    const deleteItem = secondMenu?.items.find(
      (item) => item.label === 'Delete canvas'
    );
    deleteItem?.onClick?.();

    expect(onOpenDialog).toHaveBeenCalledTimes(1);
    expect(onOpenDialog).toHaveBeenCalledWith({
      kind: 'delete',
      canvas: second,
    });
  });
});
