'use client';

import { cn } from '@conduit/ui/lib/utils';
import * as ResizablePrimitive from '@ui-sdk/react/resizable';
import type { ComponentProps } from 'react';

type WithClassName<T> = Omit<T, 'className'> & { className?: string };

function ResizablePanelGroup({
  className,
  ...props
}: WithClassName<ComponentProps<typeof ResizablePrimitive.Resizable>>) {
  return (
    <ResizablePrimitive.Resizable
      className={cn(
        // A group nested in another group's panel would inherit that panel's size and lay out at it until it hydrates.
        'flex h-full w-full [--resizable-panel-size:initial] data-[orientation=vertical]:flex-col',
        className
      )}
      {...props}
    />
  );
}

function ResizableHandle({
  withHandle,
  className,
  ...props
}: WithClassName<ComponentProps<typeof ResizablePrimitive.ResizableHandle>> & {
  withHandle?: boolean;
}) {
  return (
    <ResizablePrimitive.ResizableHandle
      className={cn(
        'bg-border ring-offset-background focus-visible:ring-ring relative flex w-px items-center justify-center after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:ring-1 focus-visible:outline-hidden data-[orientation=vertical]:h-px data-[orientation=vertical]:w-full data-[orientation=vertical]:after:left-0 data-[orientation=vertical]:after:h-1 data-[orientation=vertical]:after:w-full data-[orientation=vertical]:after:translate-x-0 data-[orientation=vertical]:after:-translate-y-1/2 [&[data-orientation=vertical]>div]:rotate-90',
        className
      )}
      {...props}
    >
      {withHandle && (
        <div className="bg-border z-10 flex h-6 w-1 shrink-0 rounded-lg" />
      )}
    </ResizablePrimitive.ResizableHandle>
  );
}

const ResizablePanel = ResizablePrimitive.ResizablePanel;

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
