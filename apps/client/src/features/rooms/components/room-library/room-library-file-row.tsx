import { fileKind, type ListedFile } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { toast } from '@conduit/ui/components/toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { FileKindIcon } from '@/components/file-kind-icon';
import { fileUrlsQuery } from '@/services/files/queries';

import { sharedByLine } from '../../lib/room-library';
import {
  roomLibraryAnchorClass,
  RoomLibraryRowBody,
  roomLibraryRowClass,
} from './room-library-row-body';

function RoomLibraryFileBody({ file }: { file: ListedFile }) {
  return (
    <RoomLibraryRowBody
      icon={<FileKindIcon contentType={file.contentType} className="size-5" />}
      title={file.name}
      subtitle={sharedByLine(file.uploader.name, file.createdAt)}
    />
  );
}

/** A file the browser should not open in place: it signs a link on demand and downloads. */
function RoomLibraryFileDownload({ file }: { file: ListedFile }) {
  const queryClient = useQueryClient();
  const [wanted, setWanted] = useState(false);
  const { data: urls } = useQuery({
    ...fileUrlsQuery([file.id]),
    enabled: wanted,
  });
  const href = urls?.get(file.id)?.downloadUrl;

  return (
    <a
      href={href ?? '#'}
      download={file.name}
      className={roomLibraryAnchorClass}
      onPointerEnter={() => setWanted(true)}
      onFocus={() => setWanted(true)}
      onClick={(event) => {
        if (href) return;
        // The link is not signed yet, as on a first tap: sign it now, then download.
        event.preventDefault();
        setWanted(true);
        void queryClient
          .fetchQuery(fileUrlsQuery([file.id]))
          .catch(() => null)
          .then((signed) => {
            // `fetchQuery` skips the query's `select`, so this is the list, not the map.
            const url = signed?.find((one) => one.id === file.id)?.downloadUrl;
            if (!url) {
              toast.error('Could not download the file. Try again.');
              return;
            }
            // A detached anchor, so the click does not come back into this handler.
            Object.assign(document.createElement('a'), {
              href: url,
              download: file.name,
            }).click();
          });
      }}
    >
      <RoomLibraryFileBody file={file} />
    </a>
  );
}

/** A sent file. It opens in the viewer, or downloads when the browser cannot show it. */
export function RoomLibraryFileRow({
  file,
  onOpen,
}: {
  file: ListedFile;
  onOpen: (file: ListedFile) => void;
}) {
  if (fileKind(file.contentType) === 'other') {
    return <RoomLibraryFileDownload file={file} />;
  }
  return (
    <Button
      type="button"
      variant="ghost"
      className={roomLibraryRowClass}
      onClick={() => onOpen(file)}
    >
      <RoomLibraryFileBody file={file} />
    </Button>
  );
}
