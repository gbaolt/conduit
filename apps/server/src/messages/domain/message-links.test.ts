import { describe, expect, it } from 'vitest';

import { MESSAGE_LINKS_MAX, messageLinksIn } from './message-links';

describe('messageLinksIn', () => {
  it('extracts every http and https link in text order', () => {
    expect(
      messageLinksIn('a http://b.test/x then https://c.test/y and done')
    ).toEqual([
      { url: 'http://b.test/x', domain: 'b.test', position: 0 },
      { url: 'https://c.test/y', domain: 'c.test', position: 1 },
    ]);
  });

  it('strips trailing punctuation', () => {
    expect(
      messageLinksIn('see https://a.test/page, or https://b.test/x.').map(
        (link) => link.url
      )
    ).toEqual(['https://a.test/page', 'https://b.test/x']);
  });

  it('keeps the first of a repeated url and numbers positions after deduping', () => {
    expect(
      messageLinksIn(
        'https://a.test https://b.test https://a.test https://c.test'
      )
    ).toEqual([
      { url: 'https://a.test', domain: 'a.test', position: 0 },
      { url: 'https://b.test', domain: 'b.test', position: 1 },
      { url: 'https://c.test', domain: 'c.test', position: 2 },
    ]);
  });

  it('lowercases the domain and removes a leading www', () => {
    expect(
      messageLinksIn('https://WWW.Example.COM/Path https://wwwx.test').map(
        (link) => link.domain
      )
    ).toEqual(['example.com', 'wwwx.test']);
  });

  it('ignores a link that does not parse', () => {
    expect(messageLinksIn('http://:80 https://ok.test')).toEqual([
      { url: 'https://ok.test', domain: 'ok.test', position: 0 },
    ]);
  });

  it('returns nothing for text without links', () => {
    expect(messageLinksIn('no links here')).toEqual([]);
  });

  it('keeps the first 20 links', () => {
    const body = Array.from(
      { length: MESSAGE_LINKS_MAX + 5 },
      (_, index) => `https://site${index}.test`
    ).join(' ');
    const links = messageLinksIn(body);
    expect(links).toHaveLength(MESSAGE_LINKS_MAX);
    expect(links.at(-1)).toEqual({
      url: `https://site${MESSAGE_LINKS_MAX - 1}.test`,
      domain: `site${MESSAGE_LINKS_MAX - 1}.test`,
      position: MESSAGE_LINKS_MAX - 1,
    });
  });
});
