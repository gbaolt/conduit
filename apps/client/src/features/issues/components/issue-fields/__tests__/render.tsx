import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>
  );
}

export const visibleEntries = (
  snapshot: Array<{ offPage?: boolean; component: string; label?: string }>
) =>
  snapshot.filter(
    (entry) =>
      !entry.offPage &&
      entry.component !== 'more' &&
      entry.component !== 'closed'
  );
