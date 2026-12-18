// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SidePanel, SidePanelLayout } from '@/components/side-panel';
import {
  WorkspaceSidebar,
  WorkspaceSidebarMain,
  WorkspaceSidebarPanel,
} from '@/features/workspace/components/workspace-sidebar';
import {
  LAYOUT_COOKIE,
  layoutCookieValue,
  parseLayout,
} from '@/features/workspace/lib/layout-cookie';

vi.mock('next/navigation', () => ({ usePathname: () => '/channel' }));

afterEach(cleanup);

const agent = createAgent();

const visible = () =>
  agent
    .snapshot()
    .filter(
      (entry) =>
        !entry.offPage &&
        entry.component !== 'more' &&
        entry.component !== 'closed'
    );

describe('resizable layouts for agents', () => {
  it('lets an agent find and resize the side panel', async () => {
    render(
      <SidePanelLayout>
        <SidePanel>Thread</SidePanel>
      </SidePanelLayout>
    );

    const components = visible();
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`
      ).toBeTruthy();
    }
    const layout = components.find(
      (entry) => entry.label === 'Side panel layout'
    );
    expect(layout?.component).toBe('resizable');
    expect(layout?.actions).toContain('setLayout');

    const result = await agent.act({
      steps: [
        { ref: 'Side panel layout', action: 'setLayout', args: [[65, 35]] },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(
      screen
        .getByRole('separator', { name: 'Resize side panel' })
        .getAttribute('aria-valuenow')
    ).toBe('65');
  });

  it('saves the sidebar width an agent sets', async () => {
    render(
      <WorkspaceSidebar defaultLayout={undefined}>
        <WorkspaceSidebarPanel>Channels</WorkspaceSidebarPanel>
        <WorkspaceSidebarMain>Page</WorkspaceSidebarMain>
      </WorkspaceSidebar>
    );

    expect(visible().map((entry) => entry.label)).toContain('Sidebar layout');

    const result = await agent.act({
      steps: [{ ref: 'Sidebar layout', action: 'setLayout', args: [[25, 75]] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(
      screen
        .getByRole('separator', { name: 'Resize sidebar' })
        .getAttribute('aria-valuenow')
    ).toBe('25');
    expect(parseLayout(layoutCookieValue(document.cookie))).toEqual({
      channels: 25,
      main: 75,
    });
    document.cookie = `${LAYOUT_COOKIE}=; max-age=0`;
  });

  it('renders the saved sidebar width in server markup', () => {
    const html = renderToString(
      <WorkspaceSidebar defaultLayout={{ channels: 22, main: 78 }}>
        <WorkspaceSidebarPanel>Channels</WorkspaceSidebarPanel>
        <WorkspaceSidebarMain>Page</WorkspaceSidebarMain>
      </WorkspaceSidebar>
    );

    expect(html).toContain('var(--resizable-panel-size, 22%)');
  });
});
