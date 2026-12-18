import { buttonVariants } from '@conduit/ui/components/button';
import type { ReactNode } from 'react';

/** A row is a ghost button that fills the list's width, so every kind of row hovers and focuses alike. */
export const roomLibraryRowClass =
  'h-auto w-full min-w-0 justify-start gap-3 rounded-none p-2 sm:p-3 text-left font-normal active:scale-none! outline-none!';

/** The same row for an `<a>`, which `Button` cannot render. */
export const roomLibraryAnchorClass = buttonVariants({
  variant: 'ghost',
  className: roomLibraryRowClass,
});

/** The icon, bold title, and grey second line that every row shows. */
export function RoomLibraryRowBody({
  icon,
  title,
  subtitle,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
}) {
  return (
    <>
      <span className="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-md">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          title={title}
          className="truncate text-sm leading-5 font-semibold"
        >
          {title}
        </span>
        <span className="text-muted-foreground truncate text-xs leading-4">
          {subtitle}
        </span>
      </span>
    </>
  );
}
