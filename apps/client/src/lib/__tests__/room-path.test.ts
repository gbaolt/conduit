import { describe, expect, it } from 'vitest';

import { parseRoomPath } from '../room-path';

describe('parseRoomPath', () => {
  it('reads channel and DM rooms', () => {
    expect(parseRoomPath('/channels/c1')).toEqual({
      kind: 'channel',
      roomId: 'c1',
    });
    expect(parseRoomPath('/dms/d1')).toEqual({ kind: 'dm', roomId: 'd1' });
    expect(parseRoomPath('/dm/d1?tab=files')).toEqual({
      kind: 'dm',
      roomId: 'd1',
    });
  });

  it('reads nothing from other routes', () => {
    expect(parseRoomPath('/')).toBeNull();
    expect(parseRoomPath('/dms')).toBeNull();
    expect(parseRoomPath('/files')).toBeNull();
    expect(parseRoomPath('/channels/c1/members')).toBeNull();
  });
});
