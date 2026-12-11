import { IconWorld } from '@tabler/icons-react';
import { useState } from 'react';

import {
  roomLibraryAnchorClass,
  RoomLibraryRowBody,
} from './room-library-row-body';

/** The site's icon once it loads, and a globe before then or when the site has none. */
function RoomLibraryFavicon({ domain }: { domain: string }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>(
    'loading'
  );
  if (status === 'failed') return <IconWorld />;
  return (
    <>
      {status === 'loading' && <IconWorld />}
      <img
        src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`}
        alt=""
        width={20}
        height={20}
        className={status === 'loaded' ? 'size-5' : 'hidden'}
        onLoad={() => setStatus('loaded')}
        onError={() => setStatus('failed')}
      />
    </>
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
