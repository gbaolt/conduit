import { Button } from '@conduit/ui/components/button';
import { IconArrowLeft, IconUser, IconX } from '@tabler/icons-react';

export function ProfileHeader({
  isSelf,
  onClose,
}: {
  isSelf: boolean;
  onClose: () => void;
}) {
  return (
    <header className="flex min-h-12 shrink-0 items-center gap-2 border-b px-2">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Back"
        className="xl:hidden pointer-coarse:size-11"
        onClick={onClose}
      >
        <IconArrowLeft />
      </Button>
      <h2 className="flex min-w-0 flex-1 items-center gap-2 font-semibold xl:ml-2">
        <IconUser className="size-4 max-xl:hidden" aria-hidden />
        {isSelf ? 'Your profile' : 'Profile'}
      </h2>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Close profile"
        className="max-xl:hidden pointer-coarse:size-11"
        onClick={onClose}
      >
        <IconX />
      </Button>
    </header>
  );
}
