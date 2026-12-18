/** The room a conversation route shows, read from its path. A query or hash after the id is ignored. */
export function parseRoomPath(
  path: string
): { kind: 'channel' | 'dm'; roomId: string } | null {
  const [, segment, roomId] =
    /^\/(channels|dms?)\/([^/?#]+)\/?(?:[?#]|$)/.exec(path) ?? [];
  if (!segment || !roomId) return null;
  return { kind: segment === 'channels' ? 'channel' : 'dm', roomId };
}
