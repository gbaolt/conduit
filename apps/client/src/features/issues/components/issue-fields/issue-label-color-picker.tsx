import {
  ColorPicker,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from '@conduit/ui/components/color-picker';
import type { Ref } from 'react';

import { labelColors } from './issue-label-dot';

/** The colors a new label can take. */
export function IssueLabelColorPicker({
  ref,
  value,
  onValueChange,
}: {
  ref?: Ref<HTMLDivElement>;
  value: string;
  onValueChange: (color: string) => void;
}) {
  return (
    <ColorPicker
      ref={ref}
      aria-label="New label color"
      className="border-t p-2"
      format="hex"
      value={value}
      onValueChange={onValueChange}
    >
      <ColorPickerSwatches aria-label="Colors" className="justify-between">
        {labelColors.map((color) => (
          <ColorPickerSwatchItem
            key={color.value}
            value={color.value}
            aria-label={color.name}
            className="size-5 rounded-full pointer-coarse:size-7"
          />
        ))}
      </ColorPickerSwatches>
    </ColorPicker>
  );
}
