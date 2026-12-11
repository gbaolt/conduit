import { fileKind, type ListedFile } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { FileKindIcon } from '@/components/file-kind-icon';
import { fileUrlsQuery } from '@/services/files/queries';

import { sharedByLine } from '../lib/room-library';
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
        if (!href) {
          event.preventDefault();
          setWanted(true);
        }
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
