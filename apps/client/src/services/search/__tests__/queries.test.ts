import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { searchQuery } from '../queries';

const options = (text: string) =>
  new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000 } },
  }).defaultQueryOptions(searchQuery(text));

describe('searchQuery', () => {
  it('refetches a revisited query, so deleted or revoked issues drop out', () => {
    expect(options('ENG-4').staleTime).toBe(0);
  });

  it('waits for text', () => {
    expect(options('  ').enabled).toBe(false);
    expect(options('ENG').enabled).toBe(true);
  });
});
