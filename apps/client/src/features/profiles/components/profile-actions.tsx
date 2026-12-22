'use client';

import { Button } from '@conduit/ui/components/button';
import { toast } from '@conduit/ui/components/toast';
import { cn } from '@conduit/ui/lib/utils';
import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';

import { useOpenDm } from '@/services/dms/hooks';
import { dmsQuery } from '@/services/dms/queries';

const PHONE = 'max-sm:h-11 max-sm:flex-1';

/** Message and Add to a channel, or on your own profile the self DM. A DM already on screen is not offered. */
export function ProfileActions({
  userId,
  isSelf,
  onAdd,
  addPending,
}: {
  userId: string;
  isSelf: boolean;
  /** Absent when there is no channel to add them to. */
  onAdd?: () => void;
  /** The channels on offer are still unknown, so the button holds its place, disabled. */
  addPending: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const openDm = useOpenDm();
  const { data: dms } = useQuery(dmsQuery);
  const dm = dms?.find((each) =>
    isSelf
      ? each.members.length === 1
      : each.members.length === 2 &&
        each.members.some((member) => member.userId === userId)
  );
  const showAdd = addPending || Boolean(onAdd);
  const showMessage = !dm || pathname !== `/dms/${dm.id}`;

  if (!showMessage && !showAdd) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-1.5 max-sm:mt-4">
      {showMessage && (
        <Button
          variant="secondary"
          size="sm"
          className={PHONE}
          disabled={openDm.isPending}
          onClick={() =>
            openDm.mutate(
              { userIds: isSelf ? [] : [userId] },
              {
                onSuccess: (opened) => router.push(`/dms/${opened.id}`),
                onError: (error) => toast.error(error.message),
              }
            )
          }
        >
          {isSelf ? 'Open your notes' : 'Message'}
        </Button>
      )}
      {showAdd && (
        <Button
          variant={showMessage ? 'ghost' : 'secondary'}
          size="sm"
          className={cn(PHONE, showMessage && 'max-sm:bg-secondary')}
          disabled={!onAdd}
          onClick={onAdd}
        >
          Add to a channel
        </Button>
      )}
    </div>
  );
}
