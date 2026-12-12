import { describe, expect, it } from 'vitest';

import { decodeLibraryCursor, encodeLibraryCursor } from './library-cursor';

describe('library cursor', () => {
  it('round-trips a position, including a sort id that holds the separator', () => {
    const position = {
      at: new Date('2026-03-04T05:06:07.089Z'),
      id: 'message|1:2',
    };

    expect(decodeLibraryCursor(encodeLibraryCursor(position))).toEqual(
      position
    );
  });

  it.each([
    '',
    'not a cursor',
    '!!!',
    Buffer.from('no separator').toString('base64url'),
    Buffer.from('not-a-date|id').toString('base64url'),
    Buffer.from('2026-03-04T05:06:07.089Z|').toString('base64url'),
  ])('reads %j as no cursor', (garbage) => {
    expect(decodeLibraryCursor(garbage)).toBeNull();
  });
});
