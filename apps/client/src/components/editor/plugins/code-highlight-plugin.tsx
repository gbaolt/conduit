import {
  $createCodeHighlightNode,
  $isCodeHighlightNode,
  $isCodeNode,
  CodeNode,
} from '@lexical/code';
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
  $getSelection,
  $isLineBreakNode,
  $isRangeSelection,
  $isTabNode,
  $isTextNode,
  $nodesOfType,
  COMMAND_PRIORITY_LOW,
  HISTORY_MERGE_TAG,
  INDENT_CONTENT_COMMAND,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_TAB_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  MOVE_TO_END,
  MOVE_TO_START,
  OUTDENT_CONTENT_COMMAND,
  tokenizeRawText,
} from 'lexical';
import { useEffect } from 'react';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguagesInfo } from 'shiki/langs';

import { CodeBlockNode } from '@/components/editor/nodes/code-block-node';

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

/** Upgrades plain TextNodes in the selected code block so `@lexical/code-core` indent/move commands never throw. */
function $ensureCodeHighlightChildren() {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;
  const anchorNode = selection.anchor.getNode();
  const focusNode = selection.focus.getNode();
  const block = $isCodeNode(anchorNode) ? anchorNode : anchorNode.getParent();
  const focusBlock = $isCodeNode(focusNode) ? focusNode : focusNode.getParent();
  if (!$isCodeNode(block) || !block.is(focusBlock)) return false;

  const anchorKey = selection.anchor.key;
  const anchorOffset = selection.anchor.offset;
  const focusKey = selection.focus.key;
  const focusOffset = selection.focus.offset;
  let newAnchorKey = anchorKey;
  let newFocusKey = focusKey;

  for (const child of block.getChildren()) {
    if (
      $isTextNode(child) &&
      !$isCodeHighlightNode(child) &&
      !$isTabNode(child)
    ) {
      const replacement = $createCodeHighlightNode(child.getTextContent());
      const oldKey = child.getKey();
      child.replace(replacement);
      if (oldKey === anchorKey) newAnchorKey = replacement.getKey();
      if (oldKey === focusKey) newFocusKey = replacement.getKey();
    }
  }
  if (newAnchorKey !== anchorKey || newFocusKey !== focusKey) {
    selection.anchor.set(newAnchorKey, anchorOffset, selection.anchor.type);
    selection.focus.set(newFocusKey, focusOffset, selection.focus.type);
  }
  return false;
}

/**
 * Registers `@lexical/code-shiki`'s keyboard/indent commands without any node transforms,
 * and paints Shiki colors purely locally via the CSS Custom Highlight API so colors never enter Yjs.
 */
export function registerLocalCssCodeHighlighting(editor: LexicalEditor) {
  const ownRanges = new Map<string, Range[]>();
  let disposed = false;

  const clearOwnRanges = () => {
    const registry = getCssHighlights();
    if (!registry) return;
    for (const [name, ranges] of ownRanges) {
      const hl = registry.get(name);
      if (!hl) continue;
      for (const range of ranges) hl.delete(range);
      if (hl.size === 0) registry.delete(name);
    }
    ownRanges.clear();
  };

  const paint = () => {
    if (disposed) return;
    const registry = getCssHighlights();
    if (!registry) return;
    clearOwnRanges();

    editor.getEditorState().read(() => {
      const blocks = editor.hasNodes([CodeBlockNode])
        ? $nodesOfType(CodeBlockNode)
        : $nodesOfType(CodeNode);

      for (const codeNode of blocks) {
        const language = codeNode.getLanguage();
        const info = language ? languageInfo(language) : undefined;
        if (!language || !info) continue;

        if (!isReady(info.id)) {
          load(info.id, info).then(
            () => {
              if (!disposed) paint();
            },
            () => undefined
          );
          continue;
        }

        const code = codeNode.getTextContent();
        if (!code) continue;

        const segments: { node: Text; start: number; end: number }[] = [];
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
        if (segments.length === 0) continue;

        const { tokens } = getShiki().highlighter.codeToTokens(code, {
          lang: info.id,
          themes: THEMES,
          defaultColor: false,
        });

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

            while (
              segIdx < segments.length &&
              segments[segIdx]!.end <= tokStart
            ) {
              segIdx++;
            }

            const name = ensureHighlightRule(light ?? dark!, dark ?? light!);
            let hl = registry.get(name);
            if (!hl) {
              hl = new Highlight();
              registry.set(name, hl);
            }
            let list = ownRanges.get(name);
            if (!list) {
              list = [];
              ownRanges.set(name, list);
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
              list.push(range);
            }
          }
        }
      }
    });
  };

  // Register only keyboard/indent handlers from `@lexical/code-shiki` without any node transforms.
  const noTransformEditor = new Proxy(editor, {
    get(target, key) {
      if (
        key === 'registerNodeTransform' ||
        key === 'registerMutationListener'
      ) {
        return () => () => undefined;
      }
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  const cleanups = [
    editor.registerCommand(
      KEY_TAB_COMMAND,
      $ensureCodeHighlightChildren,
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      INDENT_CONTENT_COMMAND,
      $ensureCodeHighlightChildren,
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      OUTDENT_CONTENT_COMMAND,
      $ensureCodeHighlightChildren,
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      MOVE_TO_START,
      $ensureCodeHighlightChildren,
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      MOVE_TO_END,
      $ensureCodeHighlightChildren,
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      KEY_ARROW_UP_COMMAND,
      (event) => (event.altKey ? $ensureCodeHighlightChildren() : false),
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      KEY_ARROW_DOWN_COMMAND,
      (event) => (event.altKey ? $ensureCodeHighlightChildren() : false),
      COMMAND_PRIORITY_LOW
    ),
    registerCodeHighlighting(noTransformEditor, tokenizer),
    editor.registerUpdateListener(() => paint()),
    () => {
      disposed = true;
      clearOwnRanges();
    },
  ];

  paint();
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
