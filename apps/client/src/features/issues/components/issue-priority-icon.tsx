import type { IssuePriority } from '@conduit/contract';
import { cn } from '@conduit/ui/lib/utils';
import {
  IconAlertSquareFilled,
  IconAntennaBars1,
  IconAntennaBars3,
  IconAntennaBars4,
  IconAntennaBars5,
  type TablerIcon,
} from '@tabler/icons-react';

const icons: Record<IssuePriority, TablerIcon> = {
  NONE: IconAntennaBars1,
  URGENT: IconAlertSquareFilled,
  HIGH: IconAntennaBars5,
  MEDIUM: IconAntennaBars4,
  LOW: IconAntennaBars3,
};

/** The priority glyph. Decorative: the priority's name sits beside it or in the control's label. */
export function IssuePriorityIcon({
  priority,
  className,
}: {
  priority: IssuePriority;
  className?: string;
}) {
  const Icon = icons[priority];
  return (
    <Icon
      aria-hidden
      className={cn(
        'size-4 shrink-0',
        priority === 'URGENT' ? 'text-warning' : 'text-muted-foreground',
        className
      )}
    />
  );
}
