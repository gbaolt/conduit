import { Button } from '@conduit/ui/components/button';
import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerEyeDropper,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSwatch,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from '@conduit/ui/components/color-picker';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@conduit/ui/components/popover';
import { PipetteIcon } from 'lucide-react';
import type * as React from 'react';

const presets = [
  '#000000',
  '#737373',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#0ea5e9',
  '#6366f1',
  '#a855f7',
  '#ec4899',
];

export function ToolbarColorPicker({
  label,
  trigger,
  value,
  onValueChange,
  onOpenChange,
}: {
  label: string;
  trigger: React.ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <ColorPicker
      aria-label={label}
      className="inline-flex"
      format="hex"
      value={value}
      onValueChange={onValueChange}
    >
      <Popover modal onOpenChange={onOpenChange}>
        <PopoverTrigger
          aria-label={label}
          render={<Button variant="ghost" size="icon-sm" />}
        >
          {trigger}
        </PopoverTrigger>
        <PopoverContent className="w-64">
          <ColorPickerArea />
          <div className="flex items-center gap-2">
            <ColorPickerEyeDropper aria-label="Pick from screen">
              <PipetteIcon aria-hidden="true" />
            </ColorPickerEyeDropper>
            <div className="flex flex-1 flex-col gap-3">
              <ColorPickerSlider channel="hue" />
              <ColorPickerSlider channel="alpha" />
            </div>
          </div>
          <ColorPickerSwatches aria-label="Presets">
            {presets.map((preset) => (
              <ColorPickerSwatchItem key={preset} value={preset} />
            ))}
          </ColorPickerSwatches>
          <div className="flex items-center gap-2">
            <ColorPickerSwatch />
            <ColorPickerInput aria-label="Hex" />
          </div>
        </PopoverContent>
      </Popover>
    </ColorPicker>
  );
}
