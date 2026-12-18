import type { Organization } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const queryKey = ['organizations', 'list'];

vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@/services/workspaces/queries', () => ({
  workspacesQuery: {
    queryKey,
    queryFn: () => new Promise<Organization[]>(() => {}),
  },
}));
vi.mock('@/services/workspaces/hooks', () => ({
  useActiveWorkspace: () => ({ data: null, isPending: true }),
}));
vi.mock('../../hooks/use-workspace-transition', () => ({
  useWorkspaceTransition: () => ({ switchWorkspace: () => {} }),
}));
vi.mock('../../hooks/use-record-last-visit', () => ({
  useRecordLastVisit: () => {},
}));

const { WorkspaceProvider } = await import('../workspace-provider');

function renderShell(queryClient: QueryClient) {
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <WorkspaceProvider>
        <p>dashboard</p>
      </WorkspaceProvider>
    </QueryClientProvider>
  );
}

// The app's QueryClient keeps data fresh for a minute (lib/query/client.ts).
function withWorkspaces(workspaces: Organization[]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000 } },
  });
  queryClient.setQueryData(queryKey, workspaces);
  return queryClient;
}

describe('WorkspaceProvider', () => {
  beforeEach(() => {
    redirect.mockClear();
  });

  it('sends a user whose workspace list loads empty to onboarding', () => {
    expect(() => renderShell(withWorkspaces([]))).toThrow(
      'NEXT_REDIRECT /onboarding'
    );
  });

  it('renders the dashboard for a user with a workspace', () => {
    const workspace = { id: 'org_1', name: 'Acme' } as Organization;

    expect(renderShell(withWorkspaces([workspace]))).toContain('dashboard');
    expect(redirect).not.toHaveBeenCalled();
  });

  it('waits for a cached empty list to refetch, as after creating a workspace', () => {
    const queryClient = withWorkspaces([]);
    void queryClient.invalidateQueries({ queryKey });

    expect(renderShell(queryClient)).toContain('dashboard');
    expect(redirect).not.toHaveBeenCalled();
  });
});
