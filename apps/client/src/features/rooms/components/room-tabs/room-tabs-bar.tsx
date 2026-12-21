'use client';

import { Button } from '@conduit/ui/components/button';
import { TabsList } from '@conduit/ui/components/tabs';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { type ReactNode, useRef } from 'react';

import { readTabStripOverflow, tabStripScrollDelta } from '../../lib/room-tab';

/** The tabs bar: a strip that scrolls sideways under fading edges, with a chevron at each end, then `end`. */
export function RoomTabsBar({
  children,
  end,
  label = 'Conversation views',
}: {
  /** The tabs. */
  children: ReactNode;
  end?: ReactNode;
  /** Accessible name for the tab list. */
  label?: string;
}) {
  const scrollViewport = useRef<HTMLDivElement>(null);
  const tabList = useRef<HTMLDivElement>(null);
  const attachTabStrip = (strip: HTMLDivElement | null) => {
    if (!strip) return;
    const viewport = scrollViewport.current;
    const list = tabList.current;
    if (!viewport || !list) return;

    const bar = strip.parentElement;
    const sync = () => {
      const next = readTabStripOverflow({
        scrollLeft: viewport.scrollLeft,
        clientWidth: viewport.clientWidth,
        scrollWidth: viewport.scrollWidth,
      });
      strip.dataset.overflowStart = String(next.canScrollStart);
      strip.dataset.overflowEnd = String(next.canScrollEnd);
    };
    const handleWheel = (event: WheelEvent) => {
      if (
        event.deltaY === 0 ||
        event.deltaX !== 0 ||
        viewport.scrollWidth <= viewport.clientWidth
      ) {
        return;
      }
      event.preventDefault();
      viewport.scrollLeft += event.deltaY;
    };

    sync();

    const observer = new ResizeObserver((entries) => {
      if (bar && entries.some((entry) => entry.target === bar)) {
        list
          .querySelector('[data-active], [data-selected]')
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      sync();
    });

    if (bar) observer.observe(bar);
    observer.observe(viewport);
    observer.observe(list);
    viewport.addEventListener('scroll', sync, { passive: true });
    viewport.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', sync);
      viewport.removeEventListener('wheel', handleWheel);
    };
  };
  const scrollTabs = (direction: 'prev' | 'next') => {
    const viewport = scrollViewport.current;
    if (!viewport) return;
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    viewport.scrollBy({
      left: tabStripScrollDelta(viewport.clientWidth, direction),
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  };

  return (
    <div className="flex shrink-0 items-center gap-1 border-b px-4">
      <div
        ref={attachTabStrip}
        data-overflow-start="false"
        data-overflow-end="false"
        className="group/tab-strip relative flex min-w-0 items-center"
      >
        <div
          ref={scrollViewport}
          className="no-scrollbar min-w-0 scroll-px-8 overflow-x-auto overflow-y-hidden [mask-image:linear-gradient(to_right,transparent_var(--tab-fade-start-clear),black_var(--tab-fade-start),black_calc(100%-var(--tab-fade-end)),transparent_calc(100%-var(--tab-fade-end-clear)))] [--tab-fade-end-clear:0px] [--tab-fade-end:0px] [--tab-fade-start-clear:0px] [--tab-fade-start:0px] group-data-[overflow-end=true]/tab-strip:[--tab-fade-end-clear:1.75rem] group-data-[overflow-end=true]/tab-strip:[--tab-fade-end:3.25rem] group-data-[overflow-start=true]/tab-strip:[--tab-fade-start-clear:1.75rem] group-data-[overflow-start=true]/tab-strip:[--tab-fade-start:3.25rem] [&::-webkit-scrollbar]:hidden"
        >
          <TabsList
            ref={tabList}
            variant="line"
            aria-label={label}
            className="h-full"
          >
            {children}
          </TabsList>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Scroll tabs left"
          onClick={() => scrollTabs('prev')}
          className="text-muted-foreground hover:text-foreground pointer-events-none invisible absolute left-0 z-10 scale-95 rounded-full opacity-0 transition-[opacity,transform,visibility] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[overflow-start=true]/tab-strip:pointer-events-auto group-data-[overflow-start=true]/tab-strip:visible group-data-[overflow-start=true]/tab-strip:scale-100 group-data-[overflow-start=true]/tab-strip:opacity-100"
        >
          <IconChevronLeft />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Scroll tabs right"
          onClick={() => scrollTabs('next')}
          className="text-muted-foreground hover:text-foreground pointer-events-none invisible absolute right-0 z-10 scale-95 rounded-full opacity-0 transition-[opacity,transform,visibility] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[overflow-end=true]/tab-strip:pointer-events-auto group-data-[overflow-end=true]/tab-strip:visible group-data-[overflow-end=true]/tab-strip:scale-100 group-data-[overflow-end=true]/tab-strip:opacity-100"
        >
          <IconChevronRight />
        </Button>
      </div>
      {end}
    </div>
  );
}
