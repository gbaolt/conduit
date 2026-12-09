import { IconWorld } from '@tabler/icons-react';
import { useState } from 'react';

import {
  roomLibraryAnchorClass,
  RoomLibraryRowBody,
} from './room-library-row-body';

/** The site's icon, or a globe when the site has none. */
function RoomLibraryFavicon({ domain }: { domain: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <IconWorld />;
  return (
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`}
      alt=""
      width={20}
      height={20}
      loading="lazy"
      className="size-5"
      onError={() => setFailed(true)}
    />
  );
}

/** A link shared in a message. It opens in a new tab. */
export function RoomLibraryLinkRow({
  url,
  title,
  domain,
}: {
  url: string;
  title: string | null;
  domain: string;
}) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={roomLibraryAnchorClass}
    >
      <RoomLibraryRowBody
        icon={<RoomLibraryFavicon domain={domain} />}
        title={title ?? url}
        subtitle={domain}
      />
    </a>
  );
}
