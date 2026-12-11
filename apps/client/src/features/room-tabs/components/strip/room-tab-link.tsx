import type { RoomBookmark } from '@conduit/contract';
import { Twemoji } from '@conduit/ui/components/twemoji';
import { IconWorld } from '@tabler/icons-react';
import type { ComponentProps } from 'react';

/** A bookmark's emoji, or a globe. Site icons are not fetched from a third party. */
export function RoomTabLinkIcon({
  bookmark,
}: {
  bookmark: Pick<RoomBookmark, 'emoji'>;
}) {
  return bookmark.emoji ? (
    <Twemoji className="size-4 shrink-0">{bookmark.emoji}</Twemoji>
  ) : (
    <IconWorld />
  );
}

/** A link pinned as a tab. It opens its address in a new browser tab. */
export function RoomTabLink({
  bookmark,
  ...props
}: ComponentProps<'a'> & { bookmark: RoomBookmark }) {
  return (
    <a
      href={bookmark.url ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
      title={bookmark.url ?? undefined}
      {...props}
    >
      <RoomTabLinkIcon bookmark={bookmark} />
      <span className="truncate">{bookmark.title}</span>
    </a>
  );
}
