'use client';

import { useEffect, useRef } from 'react';

import { startAurora } from '../lib/pixel-aurora-session';

/**
 * Single-pass pixel-matrix aurora. Paints a static t=0 CSS frame at FCP and only starts the animated canvas
 * once the page has finished loading (`readyState === 'complete'`).
 */
export function WorkspaceSplashAurora() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let stop: (() => void) | null = null;
    const start = () => {
      stop = startAurora(host);
    };

    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });

    return () => {
      window.removeEventListener('load', start);
      stop?.();
    };
  }, []);

  return (
    <div
      ref={hostRef}
      aria-hidden
      className="splash-aurora pointer-events-none absolute inset-0 overflow-hidden"
    />
  );
}
