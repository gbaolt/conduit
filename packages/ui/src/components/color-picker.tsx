'use client';

import { buttonVariants } from '@conduit/ui/components/button';
import { cn } from '@conduit/ui/lib/utils';
import {
  ColorPicker as ColorPickerPrimitive,
  ColorPickerArea as ColorPickerAreaPrimitive,
  ColorPickerAreaThumb,
  ColorPickerEyeDropper as ColorPickerEyeDropperPrimitive,
  ColorPickerInput as ColorPickerInputPrimitive,
  ColorPickerSlider as ColorPickerSliderPrimitive,
  ColorPickerSliderThumb,
  ColorPickerSwatch as ColorPickerSwatchPrimitive,
  ColorPickerSwatches as ColorPickerSwatchesPrimitive,
  ColorPickerSwatchItem as ColorPickerSwatchItemPrimitive,
} from '@ui-sdk/react/color-picker';
import * as React from 'react';

const thumbClassName =
  'size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-(--color-picker-color) shadow-sm ring-1 ring-black/20 outline-none focus-visible:ring-3 focus-visible:ring-ring/50';

function ColorPicker({
  className,
  ...props
}: React.ComponentProps<typeof ColorPickerPrimitive>) {
  return (
    <ColorPickerPrimitive
      className={cn('flex flex-col gap-2 data-disabled:opacity-50', className)}
      {...props}
    />
  );
}

function ColorPickerArea({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ColorPickerAreaPrimitive>) {
  return (
    <ColorPickerAreaPrimitive
      className={cn(
        'relative h-36 w-full touch-none rounded-sm [background:var(--color-area-background)]',
        className
      )}
      {...props}
    >
      {(state) => (
        <>
          {typeof children === 'function' ? children(state) : children}
          <ColorPickerAreaThumb className={thumbClassName} />
        </>
      )}
    </ColorPickerAreaPrimitive>
  );
}

function ColorPickerSlider({
  className,
  ...props
}: React.ComponentProps<typeof ColorPickerSliderPrimitive>) {
  return (
    <ColorPickerSliderPrimitive
      className={cn(
        'relative h-3 w-full touch-none rounded-full [background:var(--color-slider-background),repeating-conic-gradient(#d4d4d4_0_25%,#fff_0_50%)_0_0/8px_8px] data-vertical:h-full data-vertical:w-3',
        className
      )}
      {...props}
    >
      <ColorPickerSliderThumb
        className={cn(thumbClassName, 'top-1/2 in-data-vertical:left-1/2')}
      />
    </ColorPickerSliderPrimitive>
  );
}

function ColorPickerSwatch({
  className,
  ...props
}: React.ComponentProps<typeof ColorPickerSwatchPrimitive>) {
  return (
    <ColorPickerSwatchPrimitive
      className={cn(
        'relative size-8 shrink-0 overflow-hidden rounded-md ring-1 ring-black/10 [background:linear-gradient(var(--color-picker-color),var(--color-picker-color)),repeating-conic-gradient(#d4d4d4_0_25%,#fff_0_50%)_0_0/8px_8px] ring-inset',
        className
      )}
      {...props}
    />
  );
}

function ColorPickerInput({
  className,
  ...props
}: React.ComponentProps<typeof ColorPickerInputPrimitive>) {
  return (
    <ColorPickerInputPrimitive
      className={cn(
        'border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 h-8 w-full min-w-0 rounded-md border bg-transparent px-2 font-mono text-sm outline-none focus-visible:ring-3 disabled:opacity-50',
        className
      )}
      {...props}
    />
  );
}

function ColorPickerEyeDropper({
  className,
  ...props
}: React.ComponentProps<typeof ColorPickerEyeDropperPrimitive>) {
  return (
    <ColorPickerEyeDropperPrimitive
      className={cn(
        buttonVariants({ variant: 'outline', size: 'icon-sm' }),
        'data-unsupported:hidden',
        className
      )}
      {...props}
    />
  );
}

function ColorPickerSwatches({
  className,
  ...props
}: React.ComponentProps<typeof ColorPickerSwatchesPrimitive>) {
  return (
    <ColorPickerSwatchesPrimitive
      className={cn('flex flex-wrap gap-1.5', className)}
      {...props}
    />
  );
}

function ColorPickerSwatchItem({
  className,
  ...props
}: React.ComponentProps<typeof ColorPickerSwatchItemPrimitive>) {
  return (
    <ColorPickerSwatchItemPrimitive
      className={cn(
        'ring-offset-popover focus-visible:ring-ring size-6 rounded-sm bg-(--color-picker-color) ring-1 ring-black/10 outline-none not-focus-visible:not-data-[selected]:ring-inset focus-visible:ring-3 focus-visible:ring-offset-2',
        // shadcn's `data-selected:` matches only `="true"`, and ui-sdk sets the attribute empty.
        'data-[selected]:ring-foreground data-[selected]:focus-visible:ring-ring data-[selected]:ring-2 data-[selected]:ring-offset-2 data-[selected]:focus-visible:ring-3',
        // A menu or combobox around it tints a focused item, which would hide the color.
        'focus:bg-(--color-picker-color)!',
        className
      )}
      {...props}
    />
  );
}

export {
  ColorPicker,
  ColorPickerArea,
  ColorPickerEyeDropper,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSwatch,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
};
