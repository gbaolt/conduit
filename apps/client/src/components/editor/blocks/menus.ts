/** The menus only someone editing a canvas needs. Import this from code that readers never load. */
export {
  createBlockOptions,
  createTableOptions,
} from './plugins/block-options';
export { ComponentPickerMenuPlugin } from './plugins/component-picker-menu-plugin';
export { DraggableBlockPlugin } from './plugins/draggable-block-plugin';
export { FloatingTextFormatToolbarPlugin } from './plugins/floating-text-format-plugin';
export { InsertBarPlugin } from './plugins/insert-bar-plugin';
export { matchesPickerQuery } from './utils/picker-query';
