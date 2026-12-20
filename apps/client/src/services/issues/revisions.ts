/**
 * The revisions this browser's own saves produced, per issue. A save queued behind another save from the same
 * person starts from the revision that save produced, so only someone else's change conflicts.
 */
const produced = new Map<string, Map<number, number>>();

/** The revision to send for a save the person made while looking at `seen`. */
export function nextExpectedRevision(issueId: string, seen: number) {
  const chain = produced.get(issueId);
  let revision = seen;
  while (chain?.has(revision)) revision = chain.get(revision) ?? revision;
  return revision;
}

export function recordOwnRevision(issueId: string, from: number, to: number) {
  if (to <= from) return;
  const chain = produced.get(issueId) ?? new Map<number, number>();
  chain.set(from, to);
  produced.set(issueId, chain);
}
