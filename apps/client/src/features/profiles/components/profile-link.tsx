'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { parseAsString, useQueryStates } from 'nuqs';
import type { ComponentProps } from 'react';

import { splitParams } from '@/hooks/use-split';

/** Every search param a profile's links set, and the ones a navigation would drop, the Files page's filters included. */
const linkParams = {
  ...splitParams,
  tab: parseAsString,
  issue: parseAsString,
  person: parseAsString,
  type: parseAsString,
  q: parseAsString,
};

/**
 * A link out of the profile. To the page on screen it sets the params through nuqs, since a router navigation
 * would change the URL without the page seeing it. Either way the panel closes, so it covers nothing it opened.
 */
export function ProfileLink({
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, 'href' | 'onNavigate'> & { href: Route }) {
  const pathname = usePathname();
  const [, setParams] = useQueryStates(linkParams);

  return (
    <Link
      {...props}
      href={href}
      onNavigate={(event) => {
        const target = new URL(href, 'http://conduit.local');
        if (target.pathname !== pathname) return;
        event.preventDefault();
        void setParams(
          Object.fromEntries(
            Object.keys(linkParams).map((key) => [
              key,
              target.searchParams.get(key),
            ])
          )
        );
      }}
    />
  );
}
