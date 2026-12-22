import { expect, test } from 'vitest';

import { startedOn } from '../started-on';

const now = new Date(2026, 0, 1, 9);

test.each([
  [new Date(2026, 0, 1, 0, 5), 'today'],
  [new Date(2025, 11, 31, 23, 55), 'yesterday'],
  [new Date(2025, 11, 14), 'on December 14, 2025'],
])('%s reads as "%s"', (date, expected) => {
  expect(startedOn(date, now)).toBe(expected);
});

test('leaves the year out within the current year', () => {
  expect(startedOn(new Date(2026, 1, 3), new Date(2026, 5, 1))).toBe(
    'on February 3'
  );
});
