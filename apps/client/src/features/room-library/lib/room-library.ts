import type { RoomLibraryFilter, RoomLibrarySort } from '@conduit/contract';

export const LIBRARY_FILTERS: { value: RoomLibraryFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'files', label: 'Files' },
  { value: 'media', label: 'Media' },
  { value: 'links', label: 'Links' },
];

export const LIBRARY_SORTS: { value: RoomLibrarySort; label: string }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
];

const EMPTY_COPY: Record<
  RoomLibraryFilter,
  { title: string; description: string }
> = {
  all: {
    title: 'Nothing shared yet',
    description: 'Files, canvases, and links shared here show up in this tab.',
  },
  files: {
    title: 'No files yet',
    description: 'Files shared in messages show up here.',
  },
  media: {
    title: 'No media yet',
    description: 'Images and videos shared in messages show up here.',
  },
  links: {
    title: 'No links yet',
    description: 'Links shared in messages show up here.',
  },
};

/** What an empty library says: the search that found nothing, or what the filter would hold. */
export function libraryEmptyCopy(filter: RoomLibraryFilter, query: string) {
  if (query) {
    return {
      title: `No results for “${query}”`,
      description: 'Try a different word or another filter.',
    };
  }
  return EMPTY_COPY[filter];
}

const dayFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});
const yearFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** "Mar 4", with the year once it is not this year. */
export function formatSharedOn(date: Date) {
  const format =
    date.getFullYear() === new Date().getFullYear() ? dayFormat : yearFormat;
  return format.format(date);
}

/** "Shared by Ada on Mar 4". */
export function sharedByLine(name: string, date: Date) {
  return `Shared by ${name} on ${formatSharedOn(date)}`;
}
