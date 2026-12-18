'use client';

import { Button } from '@conduit/ui/components/button';
import { cn } from '@conduit/ui/lib/utils';
import {
  IconBrandCss3,
  IconBrandJavascript,
  IconBrandPrisma,
  IconBrandReact,
  IconBrandTypescript,
  IconFileCode,
  IconJson,
  IconMarkdown,
  IconTextWrap,
} from '@tabler/icons-react';
import {
  type ComponentProps,
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  use,
  useEffect,
  useState,
} from 'react';

import { CopyButton } from './copy-button';

const CodeBlockContext = createContext<{
  wrap: boolean;
  setWrap: Dispatch<SetStateAction<boolean>>;
} | null>(null);

export function useCodeBlock() {
  const context = use(CodeBlockContext);
  if (!context) throw new Error('Use this inside a CodeBlock.');
  return context;
}

/**
 * The block's wrap state. `CodeBlock` provides it. Provide it yourself where something other than React
 * renders the figure, as the composer's editor does.
 */
export function CodeBlockProvider({ children }: { children: ReactNode }) {
  const [wrap, setWrap] = useState(false);

  return (
    <CodeBlockContext value={{ wrap, setWrap }}>{children}</CodeBlockContext>
  );
}

/**
 * A framed code listing, styled by `styles/code.css`. Compose `CodeBlockToolbar`, or `CodeBlockHeader` or
 * `CodeBlockActions`, then `CodeBlockContent`, inside it.
 */
export function CodeBlock(props: ComponentProps<'figure'>) {
  return (
    <CodeBlockProvider>
      <CodeBlockFigure {...props} />
    </CodeBlockProvider>
  );
}

function CodeBlockFigure({
  className,
  children,
  ...props
}: ComponentProps<'figure'>) {
  const { wrap } = useCodeBlock();

  return (
    <figure
      {...props}
      data-slot="code-block"
      data-wrap={wrap || undefined}
      className={cn('code-block not-typeset', className)}
    >
      {children}
    </figure>
  );
}

/** The language and the actions. Without a header, `CodeBlockActions` floats in the corner on hover. */
const LANGUAGE_ICONS: Record<string, typeof IconFileCode> = {
  json: IconJson,
  css: IconBrandCss3,
  js: IconBrandJavascript,
  mjs: IconBrandJavascript,
  cjs: IconBrandJavascript,
  javascript: IconBrandJavascript,
  ts: IconBrandTypescript,
  mts: IconBrandTypescript,
  cts: IconBrandTypescript,
  typescript: IconBrandTypescript,
  jsx: IconBrandReact,
  tsx: IconBrandReact,
  md: IconMarkdown,
  mdx: IconMarkdown,
  markdown: IconMarkdown,
  prisma: IconBrandPrisma,
};

export function CodeBlockHeader({
  language,
  children,
}: {
  language: string;
  children?: ReactNode;
}) {
  // A file name labels a sent snippet, so its extension picks the icon.
  const Icon =
    LANGUAGE_ICONS[language.toLowerCase().split('.').pop()!] ?? IconFileCode;

  return (
    <figcaption data-slot="code-block-header">
      <Icon aria-hidden className="-me-1.5 size-3.5 shrink-0" />
      <span data-slot="code-block-title">{language}</span>
      <CodeBlockActions>{children}</CodeBlockActions>
    </figcaption>
  );
}

export function CodeBlockActions({ children }: { children: ReactNode }) {
  return <div data-slot="code-block-actions">{children}</div>;
}

const actionClassName =
  "text-muted-foreground [&_svg:not([class*='size-'])]:size-4";

export function CodeBlockWrapButton() {
  const { wrap, setWrap } = useCodeBlock();

  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className={actionClassName}
      aria-label="Wrap lines"
      aria-pressed={wrap}
      onClick={() => setWrap((current) => !current)}
    >
      <IconTextWrap />
    </Button>
  );
}

export function CodeBlockCopyButton({ value }: { value: string }) {
  return (
    <CopyButton
      variant="ghost"
      size="icon-xs"
      className={actionClassName}
      aria-label="Copy code"
      text={value}
    />
  );
}

/** The language header with wrap and copy, or the same buttons in the corner when the language is unknown. */
export function CodeBlockToolbar({
  code,
  language,
}: {
  code: string;
  language?: string;
}) {
  const actions = (
    <>
      <CodeBlockWrapButton />
      <CodeBlockCopyButton value={code} />
    </>
  );

  return language ? (
    <CodeBlockHeader language={language}>{actions}</CodeBlockHeader>
  ) : (
    <CodeBlockActions>{actions}</CodeBlockActions>
  );
}

type Token = {
  content: string;
  htmlStyle?: Record<string, string>;
};

const MAX_CACHED = 200;
const tokenCache = new Map<string, Token[][]>();

/**
 * Highlights with Shiki, loaded on first use. Resolves to null for a language Shiki does not know,
 * so the block keeps showing plain text.
 */
async function highlight(code: string, language: string, cache: boolean) {
  const key = `${language}\0${code}`;
  const cached = cache && tokenCache.get(key);
  if (cached) return cached;

  const { bundledLanguages, codeToTokens } = await import('shiki');
  if (!(language in bundledLanguages)) return null;

  const { tokens } = await codeToTokens(code, {
    lang: language as keyof typeof bundledLanguages,
    themes: { light: 'github-light', dark: 'github-dark' },
    defaultColor: false,
  });
  if (!cache) return tokens;
  if (tokenCache.size >= MAX_CACHED) {
    tokenCache.delete(tokenCache.keys().next().value!);
  }
  tokenCache.set(key, tokens);
  return tokens;
}

/**
 * The code's lines as tokens, plain text until its language has loaded. While changed code highlights, a line the
 * last result already held keeps its colours, so text being edited does not flash plain.
 */
export function useCodeLines(
  code: string,
  language?: string,
  mode: 'display' | 'draft' = 'display'
): Token[][] {
  const [highlighted, setHighlighted] = useState<{
    key: string;
    language: string;
    tokens: Token[][];
  } | null>(null);
  const key = `${language}\0${code}`;

  useEffect(() => {
    if (!language || language === 'text') return;
    let current = true;
    highlight(code, language, mode === 'display').then(
      (tokens) =>
        current && tokens && setHighlighted({ key, language, tokens }),
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [code, key, language, mode]);

  if (highlighted?.key === key) return highlighted.tokens;
  const previous =
    mode === 'draft' && highlighted?.language === language
      ? highlighted?.tokens
      : undefined;
  return code.split('\n').map((line, index): Token[] => {
    const tokens = previous?.[index];
    return tokens && tokens.map((token) => token.content).join('') === line
      ? tokens
      : [{ content: line }];
  });
}

/** One line's token spans, each in its light or dark colour. */
export function CodeTokens({ line }: { line: Token[] }) {
  return line.map((token, index) => (
    <span
      key={index}
      className="text-(--shiki-light) dark:text-(--shiki-dark)"
      style={token.htmlStyle}
    >
      {token.content}
    </span>
  ));
}

/** The code, as plain text until its language has loaded. */
export function CodeBlockContent({
  code,
  language,
}: {
  code: string;
  language?: string;
}) {
  const lines = useCodeLines(code, language);

  return (
    <div className="code-block-panel">
      <pre dir="ltr" tabIndex={0} data-slot="code-block-content">
        <code>
          {lines.map((line, index) => (
            <span key={index} data-line="">
              <CodeTokens line={line} />
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
