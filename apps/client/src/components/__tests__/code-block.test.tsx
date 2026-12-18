// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useCodeLines } from '../code-block';

// jsdom cannot load Shiki's wasm, so this Shiki colours every line it knows the language of.
vi.mock('shiki', () => ({
  bundledLanguages: { ts: {} },
  codeToTokens: async (code: string) => ({
    tokens: code
      .split('\n')
      .map((line) => [
        { content: line, htmlStyle: { '--shiki-light': '#000' } },
      ]),
  }),
}));

const colored = (line: { htmlStyle?: unknown }[]) =>
  line.some((token) => token.htmlStyle);

describe('useCodeLines', () => {
  it('shows plain text lines without a language', () => {
    const { result } = renderHook(() => useCodeLines('a\nb'));
    expect(result.current).toEqual([[{ content: 'a' }], [{ content: 'b' }]]);
  });

  it('keeps the colours of unchanged lines while edited code highlights', async () => {
    const { result, rerender } = renderHook(
      ({ code, language }) => useCodeLines(code, language, 'draft'),
      { initialProps: { code: 'const a = 1;', language: 'ts' } }
    );
    await waitFor(() => expect(colored(result.current[0]!)).toBe(true));

    rerender({ code: 'const a = 1;\nconst b', language: 'ts' });
    expect(colored(result.current[0]!)).toBe(true);
    expect(result.current[1]).toEqual([{ content: 'const b' }]);
    await waitFor(() => expect(colored(result.current[1]!)).toBe(true));

    rerender({ code: 'const a = 1;\nconst b', language: 'text' });
    expect(result.current.some(colored)).toBe(false);
  });
});
