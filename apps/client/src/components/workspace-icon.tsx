import { BrandIcon } from '@conduit/ui/components/brand';
import Image from 'next/image';

import { cn } from '@/lib/utils';

// A stable hue per workspace, so the same workspace always wears the same tint.
function hueOf(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

/** The workspace's uploaded icon, or a hue-tinted monogram matching `/onboarding` when it has none. */
export function WorkspaceIcon({
  id,
  name,
  logo,
  size,
  className,
}: {
  id?: string;
  name?: string;
  logo?: string | null;
  size: number;
  className?: string;
}) {
  if (logo) {
    return (
      <Image
        src={logo}
        alt=""
        width={size}
        height={size}
        className={cn('shrink-0 rounded-lg object-cover', className)}
      />
    );
  }

  if (id && name) {
    const hue = hueOf(id);

    return (
      <span
        aria-hidden
        className={cn(
          'flex shrink-0 items-center justify-center rounded-lg leading-none font-semibold select-none',
          className
        )}
        style={{
          backgroundColor: `oklch(0.94 0.04 ${hue})`,
          color: `oklch(0.42 0.1 ${hue})`,
          fontSize: `${Math.max(10, Math.round(size * 0.42))}px`,
        }}
      >
        {name.trim().charAt(0).toUpperCase() || '?'}
      </span>
    );
  }

  return <BrandIcon className={cn('shrink-0 rounded-lg', className)} />;
}
