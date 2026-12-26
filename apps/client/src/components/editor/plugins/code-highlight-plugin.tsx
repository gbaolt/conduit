import { $createCodeHighlightNode, CodeNode } from '@lexical/code';
import {
  registerCodeHighlighting,
  ShikiTokenizer,
  type Tokenizer,
} from '@lexical/code-shiki';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { mergeRegister } from '@lexical/utils';
import {
  $createLineBreakNode,
  $createTabNode,
  $getEditor,
  $getNodeByKey,
  $isLineBreakNode,
  $nodesOfType,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  tokenizeRawText,
} from 'lexical';
import { useEffect } from 'react';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguagesInfo } from 'shiki/langs';

import { CodeBlockNode } from '@/components/editor/nodes/code-block-node';
import { registerLocalCodeIndentation } from '@/components/editor/plugins/code-indentation';

// The themes `CodeBlockContent` uses, so a block reads the same in the composer and in the log.
const THEMES = { light: 'github-light', dark: 'github-dark' } as const;

type Shiki = {
  highlighter: ReturnType<typeof createHighlighterCoreSync>;
  themesLoaded: Promise<unknown>;
};

let shiki: Shiki | null = null;
let themesReady = false;

// Built on first use, so a page that never shows a code block never starts Shiki.
function getShiki() {
  if (shiki) return shiki;
  // Lexical's own Shiki tokenizer colours with one theme, so this one asks for both as CSS variables.
  const highlighter = createHighlighterCoreSync({
    engine: createJavaScriptRegexEngine(),
    themes: [],
    langs: [],
  });
  const themesLoaded = Promise.all(
    [
      import('shiki/themes/github-light.mjs'),
      import('shiki/themes/github-dark.mjs'),
    ].map((theme) =>
      theme.then((module) => highlighter.loadTheme(module.default))
    )
  ).then(
    () => {
      themesReady = true;
    },
    (error) => {
      shiki = null;
      themesReady = false;
      throw error;
    }
  );
  // Prevent unhandled rejections on language-free blocks that never await `themesLoaded`.
  void themesLoaded.catch(() => undefined);
  shiki = { highlighter, themesLoaded };
  return shiki;
}

const languagesLoading = new Map<string, Promise<unknown>>();

function languageInfo(language: string) {
  return bundledLanguagesInfo.find(
    (info) => info.id === language || info.aliases?.includes(language)
  );
}

function isReady(language: string) {
  return (
    themesReady &&
    getShiki().highlighter.getLoadedLanguages().includes(language)
  );
}

function load(language: string, info: { import: () => Promise<unknown> }) {
  let loading = languagesLoading.get(language);
  if (!loading) {
    const { highlighter, themesLoaded } = getShiki();
    loading = Promise.all([
      themesLoaded,
      highlighter.loadLanguage(info.import() as never),
    ]).catch((error) => {
      languagesLoading.delete(language);
      throw error;
    });
    languagesLoading.set(language, loading);
  }
  return loading;
}

type Token = { content: string; htmlStyle?: Record<string, string> };

function $nodesOf(lines: Token[][]) {
  const nodes: LexicalNode[] = [];
  lines.forEach((line, index) => {
    if (index) nodes.push($createLineBreakNode());
    for (const token of line) {
      const style = Object.entries(token.htmlStyle ?? {})
        .map(([property, value]) => `${property}:${value}`)
        .join(';');
      tokenizeRawText(token.content, {
        linebreak: () => nodes.push($createLineBreakNode()),
        tab: () => nodes.push($createTabNode()),
        text: (part) =>
          nodes.push($createCodeHighlightNode(part).setStyle(style)),
      });
    }
  });
  return nodes;
}

export const tokenizer: Tokenizer = {
  ...ShikiTokenizer,
  // A fence without a language keeps none, so it sends as typed and shows no language header.
  defaultLanguage: null,
  defaultTheme: THEMES.light,
  $tokenize(codeNode, language) {
    const code = codeNode.getTextContent();
    const info = language ? languageInfo(language) : undefined;

    if (language && info && isReady(info.id)) {
      const { tokens } = getShiki().highlighter.codeToTokens(code, {
        lang: info.id,
        themes: THEMES,
        defaultColor: false,
      });
      return $nodesOf(tokens);
    }

    if (language && info) {
      const editor = $getEditor();
      const key = codeNode.getKey();
      load(info.id, info).then(
        () =>
          editor.update(() => $getNodeByKey(key)?.markDirty(), {
            tag: HISTORY_MERGE_TAG,
          }),
        () => undefined
      );
    }
    return $nodesOf(code.split('\n').map((line) => [{ content: line }]));
  },
};

const HIGHLIGHT_STYLE_ID = 'conduit-shiki-highlights';
const registeredHighlightRules = new Set<string>();

function sanitizeColor(color: string) {
  return color.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function ensureHighlightRule(light: string, dark: string) {
  const name = `shiki-${sanitizeColor(light)}-${sanitizeColor(dark)}`;
  if (registeredHighlightRules.has(name) || typeof document === 'undefined') {
    return name;
  }
  let styleEl = document.getElementById(
    HIGHLIGHT_STYLE_ID
  ) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = HIGHLIGHT_STYLE_ID;
    document.head.append(styleEl);
  }
  const cssVar = `--${name}`;
  styleEl.append(
    document.createTextNode(
      `:root{${cssVar}:${light}}:root.dark{${cssVar}:${dark}}::highlight(${name}){color:var(${cssVar})}`
    )
  );
  registeredHighlightRules.add(name);
  return name;
}

function getCssHighlights(): HighlightRegistry | null {
  if (
    typeof CSS === 'undefined' ||
    !('highlights' in CSS) ||
    typeof Highlight === 'undefined'
  ) {
    return null;
  }
  return CSS.highlights;
}

type Segment = { node: Text; start: number; end: number };

type BlockCacheEntry = {
  code: string;
  language: string;
  tokens: Token[][];
  segments: Segment[];
  ranges: { name: string; range: Range }[];
};

function sameSegments(a: Segment[], b: Segment[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i]!.node !== b[i]!.node ||
      a[i]!.start !== b[i]!.start ||
      a[i]!.end !== b[i]!.end
    ) {
      return false;
    }
  }
  return true;
}

function $collectSegments(
  editor: LexicalEditor,
  codeNode: CodeNode
): Segment[] {
  const segments: Segment[] = [];
  let pos = 0;
  for (const child of codeNode.getChildren()) {
    if ($isLineBreakNode(child)) {
      pos += 1;
      continue;
    }
    const len = child.getTextContentSize();
    if (len > 0) {
      const dom = editor.getElementByKey(child.getKey());
      let textNode: Text | null = null;
      if (dom?.nodeType === 3) {
        textNode = dom as unknown as Text;
      } else if (dom?.firstChild?.nodeType === 3) {
        textNode = dom.firstChild as Text;
      }
      if (textNode && textNode.data.length >= len) {
        segments.push({ node: textNode, start: pos, end: pos + len });
      }
    }
    pos += len;
  }
  return segments;
}

function addBlockRanges(
  registry: HighlightRegistry,
  tokens: Token[][],
  segments: Segment[]
): { name: string; range: Range }[] {
  const ranges: { name: string; range: Range }[] = [];
  let tokPos = 0;
  let segIdx = 0;
  for (let lineIdx = 0; lineIdx < tokens.length; lineIdx++) {
    if (lineIdx > 0) tokPos += 1;
    for (const token of tokens[lineIdx]!) {
      const tokLen = token.content.length;
      const tokStart = tokPos;
      const tokEnd = tokStart + tokLen;
      tokPos = tokEnd;

      const light = token.htmlStyle?.['--shiki-light'];
      const dark = token.htmlStyle?.['--shiki-dark'];
      if ((!light && !dark) || tokLen === 0) continue;

      while (segIdx < segments.length && segments[segIdx]!.end <= tokStart) {
        segIdx++;
      }

      const name = ensureHighlightRule(light ?? dark!, dark ?? light!);
      let hl = registry.get(name);
      if (!hl) {
        hl = new Highlight();
        registry.set(name, hl);
      }

      for (let s = segIdx; s < segments.length; s++) {
        const seg = segments[s]!;
        if (seg.start >= tokEnd) break;
        const start = Math.max(tokStart, seg.start) - seg.start;
        const end = Math.min(tokEnd, seg.end) - seg.start;
        if (end <= start) continue;
        const range = document.createRange();
        range.setStart(seg.node, start);
        range.setEnd(seg.node, end);
        hl.add(range);
        ranges.push({ name, range });
      }
    }
  }
  return ranges;
}

/**
 * Registers local code-block keyboard/indent commands and paints Shiki colors
 * purely locally via the CSS Custom Highlight API so colors never enter Yjs.
 */
export function registerLocalCssCodeHighlighting(editor: LexicalEditor) {
  const cache = new Map<NodeKey, BlockCacheEntry>();
  let disposed = false;

  const removeBlock = (key: NodeKey, registry: HighlightRegistry) => {
    const entry = cache.get(key);
    if (!entry) return;
    for (const { name, range } of entry.ranges) {
      const hl = registry.get(name);
      if (!hl) continue;
      hl.delete(range);
      if (hl.size === 0) registry.delete(name);
    }
    cache.delete(key);
  };

  const clearAll = () => {
    const registry = getCssHighlights();
    if (!registry) {
      cache.clear();
      return;
    }
    for (const key of [...cache.keys()]) {
      removeBlock(key, registry);
    }
  };

  const paint = (
    dirtyElements: Map<NodeKey, boolean> | null,
    loadedLang?: string
  ) => {
    if (disposed) return;
    const registry = getCssHighlights();
    if (!registry) return;

    editor.getEditorState().read(() => {
      const blocks = editor.hasNodes([CodeBlockNode])
        ? $nodesOfType(CodeBlockNode)
        : $nodesOfType(CodeNode);

      const seen = new Set<NodeKey>();
      for (const codeNode of blocks) {
        const key = codeNode.getKey();
        seen.add(key);
        const existing = cache.get(key);

        if (dirtyElements !== null && existing && !dirtyElements.has(key)) {
          continue;
        }

        const language = codeNode.getLanguage();
        const info = language ? languageInfo(language) : undefined;
        if (!language || !info) {
          if (existing) removeBlock(key, registry);
          continue;
        }
        if (loadedLang && info.id !== loadedLang) {
          continue;
        }
        if (!isReady(info.id)) {
          if (existing) removeBlock(key, registry);
          load(info.id, info).then(
            () => {
              if (!disposed) paint(null, info.id);
            },
            () => undefined
          );
          continue;
        }

        const code = codeNode.getTextContent();
        if (!code) {
          if (existing) removeBlock(key, registry);
          continue;
        }

        const segments = $collectSegments(editor, codeNode);
        if (segments.length === 0) {
          if (existing) removeBlock(key, registry);
          continue;
        }

        const textMatches =
          existing !== undefined &&
          existing.language === info.id &&
          existing.code === code;
        if (textMatches && sameSegments(existing.segments, segments)) {
          continue;
        }

        const tokens = textMatches
          ? existing.tokens
          : getShiki().highlighter.codeToTokens(code, {
              lang: info.id,
              themes: THEMES,
              defaultColor: false,
            }).tokens;

        if (existing) removeBlock(key, registry);
        const ranges = addBlockRanges(registry, tokens, segments);
        cache.set(key, { code, language: info.id, tokens, segments, ranges });
      }

      for (const key of [...cache.keys()]) {
        if (!seen.has(key)) removeBlock(key, registry);
      }
    });
  };

  const cleanups = [
    registerLocalCodeIndentation(editor),
    editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
      if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
      paint(dirtyElements);
    }),
    () => {
      disposed = true;
      clearAll();
    },
  ];

  paint(null);
  return mergeRegister(...cleanups);
}

export function CodeHighlightPlugin({
  localOnly = false,
}: {
  localOnly?: boolean;
} = {}) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    getShiki();
    return localOnly
      ? registerLocalCssCodeHighlighting(editor)
      : registerCodeHighlighting(editor, tokenizer);
  }, [editor, localOnly]);

  return null;
}
