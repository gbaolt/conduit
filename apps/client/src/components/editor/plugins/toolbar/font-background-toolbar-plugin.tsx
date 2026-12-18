import {
  $getSelectionStyleValueForProperty,
  $patchStyleText,
} from '@lexical/selection';
import { $getSelection, $isRangeSelection, type BaseSelection } from 'lexical';
import { PaintBucketIcon } from 'lucide-react';
import { useState } from 'react';

import { useToolbarContext } from '@/components/editor/context/toolbar-provider';
import { useUpdateToolbarHandler } from '@/components/editor/editor-hooks/use-update-toolbar';
import { ToolbarColorPicker } from '@/components/editor/editor-ui/toolbar-color-picker';

const getThemeBackgroundColor = () => {
  if (typeof window === 'undefined') return '#fff';
  return getComputedStyle(document.documentElement).backgroundColor || '#fff';
};

export function FontBackgroundToolbarPlugin() {
  const { activeEditor } = useToolbarContext();
  const [bgColor, setBgColor] = useState(getThemeBackgroundColor);

  useUpdateToolbarHandler((selection: BaseSelection) => {
    if ($isRangeSelection(selection)) {
      setBgColor(
        $getSelectionStyleValueForProperty(
          selection,
          'background-color',
          getThemeBackgroundColor()
        ) || getThemeBackgroundColor()
      );
    }
  });

  const onBgColorChange = (value: string) => {
    setBgColor(value);
    activeEditor.update(
      () => {
        const selection = $getSelection();
        if (selection !== null) {
          $patchStyleText(selection, { 'background-color': value });
        }
      },
      { tag: 'historic' }
    );
  };

  return (
    <ToolbarColorPicker
      label="Background color"
      trigger={<PaintBucketIcon className="size-4" />}
      value={bgColor}
      onValueChange={onBgColorChange}
      onOpenChange={(open) => {
        activeEditor.setEditable(!open);
        if (!open) activeEditor.focus();
      }}
    />
  );
}
