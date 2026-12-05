import { describe, expect, it } from 'vitest';

import { bulkSkipReason } from './bulk-skip-reason';
import { organizationError } from './organization-errors';

describe('bulkSkipReason', () => {
  it.each([
    ['NOT_FOUND', 'not_found'],
    ['INVITATION_NOT_FOUND', 'not_found'],
    ['FORBIDDEN', 'forbidden'],
    ['LAST_OWNER', 'last_owner'],
  ] as const)('maps %s to a target skip', (code, reason) => {
    expect(bulkSkipReason(organizationError(code))).toBe(reason);
  });

  it('propagates unexpected failures', () => {
    const failure = new Error('database unavailable');
    expect(() => bulkSkipReason(failure)).toThrow(failure);
    const domainFailure = organizationError('STORAGE_UNAVAILABLE');
    expect(() => bulkSkipReason(domainFailure)).toThrow(domainFailure);
  });
});
