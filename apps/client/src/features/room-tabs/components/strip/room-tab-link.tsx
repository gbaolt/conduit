import type { RoomBookmark } from '@conduit/contract';
import { buttonVariants } from '@conduit/ui/components/button';
import { Twemoji } from '@conduit/ui/components/twemoji';
import { cn } from '@conduit/ui/lib/utils';
import { IconWorld } from '@tabler/icons-react';
import type { ComponentProps } from 'react';

/**
 * A link or folder tab, which opens something instead of a panel: it looks like a line `TabsTrigger` beside it,
 * with no hover fill, and reads as pressed while its popover is open.
 */
export const roomTabButtonClass = buttonVariants({
  variant: 'ghost',
  className:
    'text-foreground/60 hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground aria-expanded:text-foreground h-8 focus-visible:ring-inset max-w-48 min-w-0 gap-1.5 px-2 hover:bg-transparent active:not-aria-[haspopup]:scale-100 aria-expanded:bg-transparent dark:hover:bg-transparent',
});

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
  className,
  ...props
}: ComponentProps<'a'> & { bookmark: RoomBookmark }) {
  return (
    <a
      href={bookmark.url ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
      title={bookmark.url ?? undefined}
      className={cn(roomTabButtonClass, className)}
      {...props}
    >
      <RoomTabLinkIcon bookmark={bookmark} />
      <span className="truncate">{bookmark.title}</span>
    </a>
  );
}
