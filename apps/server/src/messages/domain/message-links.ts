import { linksIn } from '@conduit/contract';

export const MESSAGE_LINKS_MAX = 20;

export type MessageLinkRecord = {
  url: string;
  domain: string;
  position: number;
};

/** The links the Files & links tab lists for a message body: unique, in text order, at most `MESSAGE_LINKS_MAX`. */
export function messageLinksIn(body: string): MessageLinkRecord[] {
  const links: MessageLinkRecord[] = [];
  const seen = new Set<string>();
  for (const url of linksIn(body)) {
    if (links.length === MESSAGE_LINKS_MAX) break;
    if (seen.has(url) || !URL.canParse(url)) continue;
    seen.add(url);
    links.push({
      url,
      domain: new URL(url).hostname.toLowerCase().replace(/^www\./, ''),
      position: links.length,
    });
  }
  return links;
}
