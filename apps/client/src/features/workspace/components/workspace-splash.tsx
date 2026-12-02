'use client';

import type { Organization } from '@conduit/contract';
import { Brand, BrandIcon } from '@conduit/ui/components/brand';
import { type ReactNode, useEffect, useEffectEvent, useRef } from 'react';

import { WorkspaceIcon } from '@/components/workspace-icon';
import { cn } from '@/lib/utils';

import { delay } from '../lib/workspace-transition';
import { WorkspaceSplashAurora } from './workspace-splash-aurora';

const METER_CELLS = 20;
// A hidden tab runs no animation frames, so its fade never finishes. The splash ends after this instead.
const EXIT_TIMEOUT_MS = 1000;

/** A row of 6px pixel cells that fills as the workspace loads. */
export function WorkspaceSplashMeter({ progress }: { progress: number }) {
  const filled = Math.round((progress / 100) * METER_CELLS);

  return (
    <div
      role="progressbar"
      aria-label="Loading progress"
      aria-valuenow={Math.round(progress)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="flex gap-1.5"
    >
      {Array.from({ length: METER_CELLS }, (_, index) => (
        <span
          key={index}
          className={cn(
            'size-1.5 bg-white/12 transition-[background-color,opacity] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
            index < filled && 'bg-[#b8ebff]',
            index === filled - 1 &&
              progress < 100 &&
              'splash-pulse bg-white motion-reduce:animate-none'
          )}
        />
      ))}
    </div>
  );
}

/** What the splash covers: the dashboard opening, a workspace switch, or its own fade-out. */
export type WorkspaceSplashPhase = 'entering' | 'switching' | 'exiting';

/**
 * The full-screen cover and its aurora. It knows only the phase, so a status update never re-renders the
 * aurora. On `exiting` it fades out and calls `onExited` once the fade has finished on screen.
 * `data-workspace-splash` lets splash.css hide an `entering` cover before first paint on an instant entry.
 */
export function WorkspaceSplash({
  phase,
  onExited,
  children,
}: {
  phase: WorkspaceSplashPhase;
  onExited?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const exiting = phase === 'exiting';
  const exited = useEffectEvent(() => onExited?.());

  useEffect(() => {
    const cover = ref.current;
    if (!exiting || !cover) return;

    let live = true;
    const fades = cover.getAnimations().map((fade) => fade.finished);
    void Promise.race([Promise.allSettled(fades), delay(EXIT_TIMEOUT_MS)]).then(
      () => {
        if (live) exited();
      }
    );
    return () => {
      live = false;
    };
  }, [exiting]);

  return (
    <div
      ref={ref}
      data-workspace-splash={phase}
      className={cn(
        'fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#05060f] select-none',
        'transition-opacity duration-220 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
        exiting && 'pointer-events-none opacity-0'
      )}
    >
      <WorkspaceSplashAurora />
      {children}
    </div>
  );
}

/** The workspace, the meter and the status line. Only this part changes as the splash loads. */
export function WorkspaceSplashStatus({
  workspace,
  progress,
  status,
  exiting,
}: {
  workspace: Pick<Organization, 'id' | 'name' | 'logo'> | null;
  progress: number;
  status: string;
  exiting: boolean;
}) {
  const name = workspace?.name ?? 'Conduit';

  return (
    <>
      {/* Only the content shrinks and blurs on exit: the aurora stays full-bleed and only fades. */}
      <div
        role="status"
        aria-live="polite"
        aria-busy={!exiting}
        aria-label={`Loading ${name}`}
        className={cn(
          'relative flex flex-col items-center px-6',
          'transition-[transform,filter] duration-220 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
          exiting && 'scale-[0.985] blur-[2px]'
        )}
      >
        {workspace ? (
          <WorkspaceIcon
            id={workspace.id}
            name={workspace.name}
            logo={workspace.logo}
            size={76}
            className="size-19 rounded-2xl ring-1 ring-white/15"
          />
        ) : (
          <BrandIcon className="size-19 rounded-2xl ring-1 ring-white/15" />
        )}
        <p className="mt-5 max-w-md truncate text-2xl font-semibold tracking-tight text-[#f4f8ff] sm:text-3xl">
          {name}
        </p>
        <div className="mt-7">
          <WorkspaceSplashMeter progress={progress} />
        </div>
        <p className="mt-4 max-w-sm truncate text-[#a6badc]">{status}</p>
      </div>
      {workspace && (
        <div aria-hidden className="absolute bottom-9 opacity-50">
          <Brand
            className="gap-1.5"
            textClassName="text-xl font-medium text-[#f4f8ff]"
          />
        </div>
      )}
    </>
  );
}
