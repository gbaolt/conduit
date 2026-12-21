import { describe, expect, it } from 'vitest';

import { ListIssuesInputSchema } from '../issues';

describe('ListIssuesInputSchema filters.query', () => {
  const parse = (query: string) =>
    ListIssuesInputSchema.safeParse({ scope: 'assigned', filters: { query } });

  it('accepts a query and trims surrounding whitespace', () => {
    expect(parse('  login bug  ').data?.filters?.query).toBe('login bug');
  });

  it('accepts a query at the 200-character limit after trimming', () => {
    expect(parse(` ${'a'.repeat(200)} `).success).toBe(true);
  });

  it.each(['', '   ', 'a'.repeat(201)])('rejects %j', (query) => {
    expect(parse(query).success).toBe(false);
  });
});
