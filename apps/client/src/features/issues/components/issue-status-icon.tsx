import type { IssueStatus } from '@conduit/contract';
import { cn } from '@conduit/ui/lib/utils';
import {
  IconCircle,
  IconCircleCheck,
  IconCircleDashed,
  IconCircleHalf2,
  IconCircleX,
  type TablerIcon,
} from '@tabler/icons-react';

const icons: Record<IssueStatus, { Icon: TablerIcon; className: string }> = {
  BACKLOG: { Icon: IconCircleDashed, className: 'text-muted-foreground' },
  TODO: { Icon: IconCircle, className: 'text-muted-foreground' },
  IN_PROGRESS: { Icon: IconCircleHalf2, className: 'text-warning' },
  DONE: {
    Icon: IconCircleCheck,
    className: 'text-emerald-600 dark:text-emerald-500',
  },
  CANCELED: { Icon: IconCircleX, className: 'text-muted-foreground' },
};

/** The status glyph. Decorative: the status's name always sits beside it or in the control's label. */
export function IssueStatusIcon({
  status,
  className,
}: {
  status: IssueStatus;
  className?: string;
}) {
  const { Icon, className: tone } = icons[status];
  return (
    <Icon aria-hidden className={cn('size-4 shrink-0', tone, className)} />
  );
}
