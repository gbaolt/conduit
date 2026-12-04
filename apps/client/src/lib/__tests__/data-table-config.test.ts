import { describe, expect, it } from 'vitest';

import { createDataTableConfig } from '@/lib/data-table-config';

describe('createDataTableConfig', () => {
  it.each(['page', 'perPage', 'sort', 'joinOperator', 'search'])(
    'rejects a filterable column named %s',
    (id) => {
      expect(() =>
        createDataTableConfig({ columns: { [id]: { variant: 'text' } } })
      ).toThrow(`Data table column id "${id}" is reserved`);
    }
  );

  it('accepts ordinary column ids and parses their filters from the URL', () => {
    const config = createDataTableConfig({
      columns: { role: { variant: 'select' }, email: { variant: 'text' } },
    });

    const query = config.parse('?role=admin,owner&page=2');

    expect(query.page).toBe(2);
    expect(query.filters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'role', value: ['admin', 'owner'] }),
      ])
    );
  });
});
