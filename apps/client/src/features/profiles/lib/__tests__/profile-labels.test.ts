import { expect, it } from 'vitest';

import { joinedLabel } from '../profile-labels';

const now = new Date(2026, 11, 23, 12);

it('says when a member joined, with the year only once it is not this one', () => {
  expect(joinedLabel('admin', new Date(2026, 11, 14), now)).toBe(
    'Admin, joined December 14'
  );
  expect(joinedLabel('member', new Date(2025, 0, 3), now)).toBe(
    'Member, joined January 3, 2025'
  );
  expect(joinedLabel('owner', new Date(2026, 11, 23, 1), now)).toBe(
    'Owner, joined today'
  );
});
