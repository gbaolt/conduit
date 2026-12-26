import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from '@conduit/ui/components/command';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useBasicTypeaheadTriggerMatch } from '@lexical/react/LexicalTypeaheadMenuPlugin';
import { LexicalTypeaheadMenuPlugin } from '@lexical/react/LexicalTypeaheadMenuPlugin';
import type { TextNode } from 'lexical';
import {
  type JSX,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { useEditorModal } from '@/components/editor/editor-hooks/use-modal';
import { excludeCodeTrigger } from '@/components/editor/nodes/code-block-node';
import type { ComponentPickerOption } from '@/components/editor/plugins/picker/component-picker-option';
import { matchesPickerQuery } from '@/components/editor/utils/picker-query';
import { cn } from '@/lib/utils';

function ComponentPickerMenu({
  options,
  selectedIndex,
  selectOptionAndCleanUp,
  setHighlightedIndex,
}: {
  options: Array<ComponentPickerOption>;
  selectedIndex: number | null;
  selectOptionAndCleanUp: (option: ComponentPickerOption) => void;
  setHighlightedIndex: (index: number) => void;
}) {
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (selectedIndex !== null && itemRefs.current[selectedIndex]) {
      itemRefs.current[selectedIndex]?.scrollIntoView({
        block: 'nearest',
        behavior: 'auto',
      });
    }
  }, [selectedIndex]);

  return (
    <div className="bg-popover text-popover-foreground absolute h-min min-w-48 rounded-md border shadow-md">
      <Command
        className="rounded-md p-0.5"
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightedIndex(
              selectedIndex !== null
                ? (selectedIndex - 1 + options.length) % options.length
                : options.length - 1
            );
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightedIndex(
              selectedIndex !== null ? (selectedIndex + 1) % options.length : 0
            );
          }
        }}
      >
        <CommandList className="w-56">
          <CommandGroup>
            {options.map((option, index) => (
              <CommandItem
                key={option.key}
                ref={(el: HTMLDivElement | null) => {
                  itemRefs.current[index] = el;
                }}
                value={option.title}
                onMouseEnter={() => setHighlightedIndex(index)}
                onSelect={() => {
                  selectOptionAndCleanUp(option);
                }}
                className={cn(
                  '[&_svg]:text-muted-foreground flex items-center gap-2',
                  selectedIndex === index
                    ? 'bg-accent text-accent-foreground'
                    : 'bg-transparent!'
                )}
              >
                {option.icon}
                {option.title}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </div>
  );
}

export function ComponentPickerMenuPlugin({
  baseOptions = [],
  dynamicOptionsFn,
}: {
  baseOptions?: Array<ComponentPickerOption>;
  dynamicOptionsFn?: ({
    queryString,
  }: {
    queryString: string;
  }) => Array<ComponentPickerOption>;
}): JSX.Element {
  const [editor] = useLexicalComposerContext();
  const [modal, showModal] = useEditorModal();
  const [queryString, setQueryString] = useState<string | null>(null);

  const baseTriggerMatch = useBasicTypeaheadTriggerMatch('/', {
    minLength: 0,
  });
  const checkForTriggerMatch = useMemo(
    () => excludeCodeTrigger(baseTriggerMatch),
    [baseTriggerMatch]
  );

  const options = useMemo(() => {
    if (!queryString) {
      return baseOptions;
    }

    return [
      ...(dynamicOptionsFn?.({ queryString }) || []),
      ...baseOptions.filter((option) =>
        matchesPickerQuery(option, queryString)
      ),
    ];
  }, [baseOptions, dynamicOptionsFn, queryString]);

  const onSelectOption = useCallback(
    (
      selectedOption: ComponentPickerOption,
      nodeToRemove: TextNode | null,
      closeMenu: () => void,
      matchingString: string
    ) => {
      editor.update(() => {
        nodeToRemove?.remove();
        selectedOption.onSelect(matchingString, editor, showModal);
        closeMenu();
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor]
  );

  return (
    <>
      {modal}
      <LexicalTypeaheadMenuPlugin
        onQueryChange={setQueryString}
        onSelectOption={onSelectOption}
        triggerFn={checkForTriggerMatch}
        options={options}
        menuRenderFn={(
          anchorElementRef,
          { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex }
        ) => {
          return anchorElementRef.current && options.length
            ? createPortal(
                <ComponentPickerMenu
                  options={options}
                  selectedIndex={selectedIndex}
                  selectOptionAndCleanUp={selectOptionAndCleanUp}
                  setHighlightedIndex={setHighlightedIndex}
                />,
                anchorElementRef.current
              )
            : null;
        }}
      />
    </>
  );
}
