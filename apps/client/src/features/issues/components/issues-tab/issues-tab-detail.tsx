import { Sheet, SheetContent } from '@conduit/ui/components/sheet';

import { useMediaQuery } from '@/hooks/use-media-query';

import { IssueDetail } from '../issue-detail/issue-detail';

/** The open issue. From xl it is a column beside the list, narrower it is a sheet over it. */
export function IssuesTabDetail({
  roomId,
  issueKey,
  onClose,
}: {
  roomId: string;
  issueKey: string;
  onClose: () => void;
}) {
  const docked = useMediaQuery('(min-width: 80rem)');
  const detail = (
    <IssueDetail
      key={issueKey}
      roomId={roomId}
      issueKey={issueKey}
      onClose={onClose}
    />
  );

  if (docked) {
    return <aside className="w-[400px] shrink-0 border-l">{detail}</aside>;
  }
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        aria-label={`Issue ${issueKey}`}
        className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        {detail}
      </SheetContent>
    </Sheet>
  );
}
