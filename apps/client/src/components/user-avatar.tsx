import { cn } from '@conduit/ui/lib/utils';
import Image from 'next/image';

export function UserAvatar({
  name,
  image,
  loadSize = 32,
  className,
}: {
  name: string;
  image?: string | null;
  /** The width in pixels to request the photo at. `className` sets the drawn size. */
  loadSize?: number;
  className?: string;
}) {
  if (image) {
    return (
      <Image
        src={image}
        alt="User avatar"
        width={loadSize}
        height={loadSize}
        className={cn('size-8 rounded-full object-cover', className)}
      />
    );
  }

  const initial = name.trim().charAt(0).toUpperCase() || '?';

  return (
    <span
      className={cn(
        'bg-muted text-muted-foreground flex size-8 items-center justify-center rounded-full text-xs font-medium',
        className
      )}
    >
      {initial}
    </span>
  );
}
