import {
  $getSelectionStyleValueForProperty,
  $patchStyleText,
} from '@lexical/selection';
import { $getSelection, $isRangeSelection, type BaseSelection } from 'lexical';
import { BaselineIcon } from 'lucide-react';
import { useState } from 'react';

import { useToolbarContext } from '@/components/editor/context/toolbar-provider';
import { useUpdateToolbarHandler } from '@/components/editor/editor-hooks/use-update-toolbar';
import { ToolbarColorPicker } from '@/components/editor/editor-ui/toolbar-color-picker';

const getThemeForegroundColor = () => {
  if (typeof window === 'undefined') return '#000';
  return getComputedStyle(document.documentElement).color || '#000';
};

export function FontColorToolbarPlugin() {
  const { activeEditor } = useToolbarContext();
  const [fontColor, setFontColor] = useState(getThemeForegroundColor);

  useUpdateToolbarHandler((selection: BaseSelection) => {
    if ($isRangeSelection(selection)) {
      setFontColor(
        $getSelectionStyleValueForProperty(
          selection,
          'color',
          getThemeForegroundColor()
        ) || getThemeForegroundColor()
      );
    }
  });

  const onFontColorChange = (value: string) => {
    setFontColor(value);
    activeEditor.update(() => {
      const selection = $getSelection();
      if (selection !== null) {
        $patchStyleText(selection, { color: value });
      }
    });
  };

  return (
    <ToolbarColorPicker
      label="Text color"
      trigger={<BaselineIcon className="size-4" />}
      value={fontColor}
      onValueChange={onFontColorChange}
      onOpenChange={(open) => {
        activeEditor.setEditable(!open);
        if (!open) activeEditor.focus();
      }}
    />
  );
}
