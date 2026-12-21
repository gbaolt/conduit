import { describe, expect, it } from 'vitest';

import { IssueFieldsSchema, ListIssuesInputSchema } from '../issues';

describe('IssueFieldsSchema.shape.title', () => {
  const parse = (title: string) =>
    IssueFieldsSchema.shape.title.safeParse(title);

  it('rejects an empty or blank title with a user-facing message', () => {
    expect(parse('').error?.issues[0]?.message).toBe('Add a title.');
    expect(parse('   ').error?.issues[0]?.message).toBe('Add a title.');
  });

  it('accepts a 256-character title after trimming', () => {
    const result = parse(` ${'a'.repeat(256)} `);
    expect(result.success).toBe(true);
    expect(result.data).toBe('a'.repeat(256));
  });

  it('rejects a title over 256 characters with the limit message', () => {
    expect(parse('a'.repeat(257)).error?.issues[0]?.message).toBe(
      'Use 256 characters or fewer.'
    );
  });
});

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
