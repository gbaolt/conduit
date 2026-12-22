'use client';

import { cn } from '@conduit/ui/lib/utils';
import * as React from 'react';

const PIXELS_PER_SECOND = 40;
/** The share of the `marquee` keyframes that moves. The rest holds still at each end. */
const MOVING_SHARE = 0.8;

/** Sizes the slide to the overflow, so every row moves at one speed and a row that fits stays put. */
function fitSlide(event: React.AnimationEvent<HTMLSpanElement>) {
  const line = event.currentTarget;
  if (event.target !== line || !line.parentElement) return;
  const overflow = Math.max(
    0,
    line.scrollWidth - line.parentElement.clientWidth
  );
  line.style.setProperty('--marquee-shift', `${-overflow}px`);
  line.style.setProperty(
    '--marquee-duration',
    `${Math.max(1, overflow / PIXELS_PER_SECOND / MOVING_SHARE)}s`
  );
}

/**
 * The content of a menu item on one line. While the item is highlighted, content wider than the item slides to
 * its end and back. With reduced motion it wraps instead.
 */
function ItemMarquee({
  className,
  children,
  ...props
}: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="item-marquee"
      className={cn(
        'min-w-0 flex-1 gap-[inherit] overflow-hidden mask-r-from-[calc(100%-0.75rem)]',
        className
      )}
      {...props}
    >
      <span
        onAnimationStart={fitSlide}
        className="motion-safe:in-data-highlighted:animate-marquee flex w-max min-w-full items-center gap-[inherit] pe-3 whitespace-nowrap motion-reduce:w-full motion-reduce:whitespace-normal"
      >
        {children}
      </span>
    </span>
  );
}

export { ItemMarquee };
