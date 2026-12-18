import { useEffect, useEffectEvent, useRef } from 'react';

/**
 * A ref for an element at the end of a list. While `enabled`, `onReached` runs when the element nears the
 * viewport, and again after each page (`itemCount`) if it is still there.
 */
export function useLoadMore(
  onReached: () => void,
  enabled: boolean,
  itemCount: number
) {
  const sentinel = useRef<HTMLDivElement>(null);
  const reached = useEffectEvent(onReached);

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !enabled) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) reached();
      },
      { rootMargin: '200px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, itemCount]);

  return sentinel;
}
