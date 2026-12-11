import { Button } from '@conduit/ui/components/button';
import {
  IconAt,
  IconBold,
  IconBraces,
  IconCode,
  IconItalic,
  IconLink,
  IconList,
  IconListNumbers,
  IconMoodSmile,
  IconPlus,
  IconSend2,
  IconStrikethrough,
} from '@tabler/icons-react';

const FORMAT_GROUPS = [
  [IconBold, IconItalic, IconStrikethrough],
  [IconLink],
  [IconList, IconListNumbers],
  [IconCode, IconBraces],
];

export function ComposerSkeleton() {
  return (
    <div className="border-border bg-input/30 dark:bg-background rounded-2xl border p-1 shadow-sm not-dark:shadow-[inset_0_1.5px_0_0_rgba(255,255,255,1),0_0_0_1px_rgba(0,0,0,0.04)]">
      <div className="outline-shadow bg-background dark:bg-pane relative flex flex-col rounded-xl border">
        <div className="border-border/60 hidden items-center gap-0.5 border-b p-1 sm:flex">
          {FORMAT_GROUPS.map((group, index) => (
            <div key={index} className="flex items-center gap-0.5">
              {index > 0 && <span className="bg-border mx-1 h-4 w-px" />}
              {group.map((Icon, iconIndex) => (
                <Button key={iconIndex} size="icon-xs" variant="ghost" disabled>
                  <Icon className="size-4" />
                </Button>
              ))}
            </div>
          ))}
        </div>
        <div className="h-11" />
        <div className="flex items-center gap-0.5 p-1.5 pt-1">
          <Button
            size="icon-sm"
            variant="secondary"
            className="rounded-full"
            disabled
          >
            <IconPlus className="size-5" />
          </Button>
          {[IconMoodSmile, IconAt].map((Icon, index) => (
            <Button key={index} size="icon-sm" variant="ghost" disabled>
              <Icon className="size-5" />
            </Button>
          ))}
          <Button size="icon-sm" className="ml-auto" disabled>
            <IconSend2 className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
