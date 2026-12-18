// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  ColorPicker,
  ColorPickerAlphaSlider,
  ColorPickerHueSlider,
} from '@/components/editor/editor-ui/color-picker';

afterEach(cleanup);

describe('ColorPicker sliders', () => {
  it('hide the fill on the part the slider renders', () => {
    const { container } = render(
      <ColorPicker inline defaultValue="#ff0000">
        <ColorPickerHueSlider />
        <ColorPickerAlphaSlider />
      </ColorPicker>
    );

    // The slider root keeps its own data-slot, so find both sliders by it.
    const sliders = container.querySelectorAll('[data-slot="slider"]');
    expect(sliders).toHaveLength(2);

    for (const slider of sliders) {
      // The gradient track must show through, so the indicator stays transparent.
      expect(slider.className).toContain(
        "[&_[data-slot='slider-indicator']]:bg-transparent"
      );
      expect(
        slider.querySelector('[data-slot="slider-indicator"]')
      ).not.toBeNull();
    }
  });
});
