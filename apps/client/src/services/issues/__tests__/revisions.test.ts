import { describe, expect, it } from 'vitest';

import { nextExpectedRevision, recordOwnRevision } from '../revisions';

describe('nextExpectedRevision', () => {
  it('does not chain a no-op back to itself', () => {
    recordOwnRevision('unchanged', 3, 3);
    expect(nextExpectedRevision('unchanged', 3)).toBe(3);
  });

  it('starts a queued save from the revision the same person just produced', () => {
    const id = `issue-${Math.random()}`;
    expect(nextExpectedRevision(id, 1)).toBe(1);

    recordOwnRevision(id, 1, 2);
    recordOwnRevision(id, 2, 3);

    expect(nextExpectedRevision(id, 1)).toBe(3);
  });

  it('keeps the seen revision when someone else changed the issue, so the server reports the conflict', () => {
    const id = `issue-${Math.random()}`;
    recordOwnRevision(id, 1, 2);

    // Revision 3 came from another person; this browser never produced anything from it.
    expect(nextExpectedRevision(id, 3)).toBe(3);
    expect(nextExpectedRevision(`other-${id}`, 1)).toBe(1);
  });
});
