import { Button } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import { IconDots, IconTrash, IconX } from '@tabler/icons-react';

export function IssueDetailHeader({
  issueKey,
  onDelete,
  onClose,
}: {
  issueKey: string;
  /** Omitted when the viewer cannot edit, so the menu is not rendered. */
  onDelete?: () => void;
  onClose: () => void;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-4">
      <h2 className="flex-1 font-semibold">{issueKey}</h2>
      {onDelete && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`More actions for ${issueKey}`}
              />
            }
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
