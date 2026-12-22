import { useQuery } from '@tanstack/react-query';
import type { Route } from 'next';
import Link from 'next/link';
import { parseAsString, useQueryStates } from 'nuqs';

import { useOpenSplit } from '@/hooks/use-split';
import { threadRootQuery } from '@/services/messages/queries';
import { roomQuery } from '@/services/rooms/queries';

export function IssueSource({
  messageId,
  roomId,
}: {
  messageId: string;
  roomId: string;
}) {
  const [, setIssue] = useQueryStates({
    issue: parseAsString,
    tab: parseAsString,
  });
  const openSplit = useOpenSplit();
  const message = useQuery({ ...threadRootQuery(messageId), retry: false });
  const source = message.isSuccess ? message.data : undefined;
  const room = useQuery({
    ...roomQuery(source?.roomId ?? ''),
    enabled: !!source?.roomId,
    retry: false,
  });
  if (!source || !room.isSuccess || room.data.id !== source.roomId) return null;
  const params = new URLSearchParams();
  if (source.parentId) params.set('thread', source.parentId);
  params.set('message', source.id);
  const base = room.data.kind === 'dm' ? '/dms' : '/channels';
  return (
    <Link
      href={`${base}/${source.roomId}?${params}` as Route}
      onNavigate={(event) => {
        if (source.roomId !== roomId) return;
        event.preventDefault();
        void setIssue({ issue: null, tab: null });
        void openSplit({ thread: source.parentId, message: source.id });
      }}
      className="text-link text-sm hover:underline"
    >
      View original message
    </Link>
  );
}
