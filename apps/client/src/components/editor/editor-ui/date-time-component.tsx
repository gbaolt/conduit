import { Button } from '@conduit/ui/components/button';
import { Calendar } from '@conduit/ui/components/calendar';
import { Checkbox } from '@conduit/ui/components/checkbox';
import { Input } from '@conduit/ui/components/input';
import { Label } from '@conduit/ui/components/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@conduit/ui/components/popover';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useLexicalNodeSelection } from '@lexical/react/useLexicalNodeSelection';
import { format, parseISO, setHours, setMinutes } from 'date-fns';
import {
  $getNodeByKey,
  IS_BOLD,
  IS_HIGHLIGHT,
  IS_ITALIC,
  IS_STRIKETHROUGH,
  IS_UNDERLINE,
  type NodeKey,
} from 'lexical';
import { CalendarIcon } from 'lucide-react';
import type { JSX } from 'react';
import * as React from 'react';
import { useState } from 'react';

import {
  $isDateTimeNode,
  type DateTimeNode,
} from '@/components/editor/nodes/date-time-node';
import { cn } from '@/lib/utils';

const userTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export default function DateTimeComponent({
  dateTime,
  format: textFormat,
  nodeKey,
}: {
  dateTime: Date | undefined;
  format: number;
  nodeKey: NodeKey;
}): JSX.Element {
  const [editor] = useLexicalComposerContext();
  const [selected, setSelected] = useState(dateTime);
  const [includeTime, setIncludeTime] = useState(() => {
    if (!dateTime) return false;
    return dateTime.getHours() !== 0 || dateTime.getMinutes() !== 0;
  });
  const [timeValue, setTimeValue] = useState(() => {
    if (!dateTime) return '00:00';
    const h = dateTime.getHours();
    const m = dateTime.getMinutes();
    if (h !== 0 || m !== 0) {
      return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
    }
    return '00:00';
  });
  const [isNodeSelected] = useLexicalNodeSelection(nodeKey);

  const withDateTimeNode = (cb: (node: DateTimeNode) => void): void => {
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if ($isDateTimeNode(node)) {
        cb(node);
      }
    });
  };

  const handleCheckedChange = (checked: boolean) => {
    withDateTimeNode((node) => {
      if (checked) {
        setIncludeTime(true);
      } else {
        if (selected) {
          node.setDateTime(setHours(setMinutes(selected, 0), 0));
        }
        setIncludeTime(false);
        setTimeValue('00:00');
      }
    });
  };

  const handleTimeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    withDateTimeNode((node) => {
      const time = e.target.value;
      if (!selected) {
        setTimeValue(time);
        return;
      }
      const [hours = 0, minutes = 0] = time
        .split(':')
        .map((s) => parseInt(s, 10));
      const newDate = setHours(setMinutes(selected, minutes), hours);
      setSelected(newDate);
      node.setDateTime(newDate);
      setTimeValue(time);
    });
  };

  const handleDaySelect = (day: unknown) => {
    withDateTimeNode((node) => {
      if (typeof day !== 'string') {
        setSelected(undefined);
        return;
      }
      const date = parseISO(day);
      const [hours, minutes] = timeValue.split(':').map((s) => parseInt(s, 10));
      const newDate = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate(),
        hours,
        minutes
      );
      node.setDateTime(newDate);
      setSelected(newDate);
    });
  };

  const displayLabel = dateTime
    ? format(dateTime, includeTime ? 'PPP p' : 'PPP')
    : null;

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            data-empty={!dateTime}
            data-selected={isNodeSelected}
            className={cn(
              'inline-flex h-auto gap-1.5 px-2 py-0.5 text-sm font-normal',
              'data-[empty=true]:text-muted-foreground',
              'data-[selected=true]:ring-primary data-[selected=true]:ring-2',
              textFormat & IS_BOLD && 'font-bold',
              textFormat & IS_ITALIC && 'italic',
              textFormat & IS_UNDERLINE && 'underline',
              textFormat & IS_STRIKETHROUGH && 'line-through',
              textFormat & IS_HIGHLIGHT &&
                'bg-accent text-accent-foreground hover:bg-accent/80'
            )}
          >
            <CalendarIcon className="size-3.5" />
            {displayLabel ?? <span>Pick a date</span>}
          </Button>
        }
      />
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          captionLayout="dropdown"
          mode="single"
          value={selected ? format(selected, 'yyyy-MM-dd') : null}
          onValueChange={handleDaySelect}
          showOutsideDays={false}
          min="1925-01-01"
          max="2042-08-31"
        />
        <div className="border-t px-3 py-2">
          <div className="flex items-center gap-2">
            <Checkbox
              id={`include-time-${nodeKey}`}
              checked={includeTime}
              onCheckedChange={(checked) =>
                handleCheckedChange(checked === true)
              }
            />
            <Label
              htmlFor={`include-time-${nodeKey}`}
              className="flex items-center gap-2"
            >
              <Input
                type="time"
                value={timeValue}
                onChange={handleTimeChange}
                disabled={!includeTime}
                className="h-7 w-28 px-1.5 text-xs"
              />
              <span className="text-muted-foreground text-xs">
                {userTimeZone}
              </span>
            </Label>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
