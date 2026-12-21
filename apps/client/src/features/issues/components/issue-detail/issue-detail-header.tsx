import { Button, buttonVariants } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import { cn } from '@conduit/ui/lib/utils';
import { IconDots, IconHistory, IconTrash, IconX } from '@tabler/icons-react';

/** The pinned top bar: the key, the History toggle, the actions menu and Close. */
export function IssueDetailHeader({
  issueKey,
  history,
  onDelete,
  onClose,
}: {
  issueKey: string;
  /** Whether the issue's history shows in place of its conversation. Omitted before the issue loads. */
  history?: { open: boolean; onOpenChange: (open: boolean) => void };
  /** Omitted when the viewer cannot edit, so the menu is not rendered. */
  onDelete?: () => void;
  onClose: () => void;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-4">
      <h2 className="flex-1 font-semibold">{issueKey}</h2>
      {history && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="History"
          aria-pressed={history.open}
          className="aria-pressed:bg-muted"
          onClick={() => history.onOpenChange(!history.open)}
        >
          <IconHistory />
        </Button>
      )}
      {onDelete && (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`More actions for ${issueKey}`}
            className={cn(
              buttonVariants({ variant: 'ghost', size: 'icon-sm' })
            )}
          >
            <IconDots />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <IconTrash />
              Delete issue
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Close issue"
        onClick={onClose}
      >
        <IconX />
      </Button>
    </header>
  );
}
