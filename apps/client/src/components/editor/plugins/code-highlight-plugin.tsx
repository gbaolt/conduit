import {
  $createCodeHighlightNode,
  $isCodeHighlightNode,
  $isCodeNode,
  CodeHighlightNode,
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
  $createTextNode,
  $getEditor,
  $getNodeByKey,
  $getSelection,
  $hasUpdateTag,
  $isLineBreakNode,
  $isRangeSelection,
  $isTabNode,
  $isTextNode,
  $onUpdate,
  COLLABORATION_TAG,
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  TextNode,
  tokenizeRawText,
} from 'lexical';
import { useEffect } from 'react';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguagesInfo } from 'shiki/langs';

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

    if (language && info && isReady(language)) {
      const { tokens } = getShiki().highlighter.codeToTokens(code, {
        lang: language,
        themes: THEMES,
        defaultColor: false,
      });
      return $nodesOf(tokens);
    }

    if (language && info) {
      const editor = $getEditor();
      const key = codeNode.getKey();
      load(language, info).then(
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

function isSameToken(a: LexicalNode, b: LexicalNode) {
  return (
    ($isCodeHighlightNode(a) &&
      $isCodeHighlightNode(b) &&
      a.getTextContent() === b.getTextContent() &&
      a.getHighlightType() === b.getHighlightType() &&
      a.getStyle() === b.getStyle()) ||
    ($isTabNode(a) && $isTabNode(b)) ||
    ($isLineBreakNode(a) && $isLineBreakNode(b))
  );
}

function diffRange(prev: LexicalNode[], next: LexicalNode[]) {
  let start = 0;
  while (start < prev.length && start < next.length) {
    if (!isSameToken(prev[start]!, next[start]!)) break;
    start++;
  }
  const maxTail = Math.min(prev.length, next.length) - start;
  let tail = 0;
  while (tail < maxTail) {
    if (
      !isSameToken(prev[prev.length - 1 - tail]!, next[next.length - 1 - tail]!)
    ) {
      break;
    }
    tail++;
  }
  return {
    from: start,
    to: prev.length - tail,
    replacement: next.slice(start, next.length - tail),
  };
}

function $spliceRetainingSelection(node: CodeNode, updateFn: () => boolean) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    updateFn();
    return;
  }
  const { anchor } = selection;
  const anchorOffset = anchor.offset;
  const isNewLineAnchor =
    anchor.type === 'element' &&
    $isLineBreakNode(node.getChildAtIndex(anchorOffset - 1));
  let textOffset = 0;
  if (!isNewLineAnchor) {
    const anchorNode = anchor.getNode();
    textOffset =
      anchorOffset +
      anchorNode
        .getPreviousSiblings()
        .reduce((offset, sibling) => offset + sibling.getTextContentSize(), 0);
  }
  if (!updateFn()) return;
  if (isNewLineAnchor) {
    anchor.getNode().select(anchorOffset, anchorOffset);
    return;
  }
  for (const child of node.getChildren()) {
    const isText = $isTextNode(child);
    if (isText || $isLineBreakNode(child)) {
      const size = child.getTextContentSize();
      if (isText && size >= textOffset) {
        child.select(textOffset, textOffset);
        return;
      }
      textOffset -= size;
    }
  }
}

/**
 * Highlights only code blocks that this browser edited locally, skipping remote collaboration
 * and history updates so an idle peer never rewrites someone else's code block into Yjs.
 */
export function registerLocalCodeHighlighting(
  editor: LexicalEditor,
  localKeys: Set<NodeKey>
) {
  const highlighting = new Set<NodeKey>();
  let scheduledClear = false;

  const $highlightCodeNode = (node: CodeNode) => {
    if ($hasUpdateTag(COLLABORATION_TAG) || $hasUpdateTag(HISTORIC_TAG)) {
      return;
    }
    const key = node.getKey();
    if (!$hasUpdateTag(HISTORY_MERGE_TAG)) {
      localKeys.add(key);
    }
    if (!localKeys.has(key) || highlighting.has(key)) return;
    highlighting.add(key);
    if (!scheduledClear) {
      scheduledClear = true;
      $onUpdate(() => {
        scheduledClear = false;
        highlighting.clear();
      });
    }
    $spliceRetainingSelection(node, () => {
      const current = $getNodeByKey(key);
      if (!$isCodeNode(current) || !current.isAttached()) return false;
      const lang = current.getLanguage() || tokenizer.defaultLanguage;
      const next = tokenizer.$tokenize(current, lang ?? undefined);
      const { from, to, replacement } = diffRange(current.getChildren(), next);
      if (from !== to || replacement.length > 0) {
        current.splice(from, to - from, replacement);
        return true;
      }
      return false;
    });
  };

  const $textTransform = (node: TextNode) => {
    const parent = node.getParent();
    if ($isCodeNode(parent)) {
      $highlightCodeNode(parent);
    } else if (
      $isCodeHighlightNode(node) &&
      !$hasUpdateTag(COLLABORATION_TAG) &&
      !$hasUpdateTag(HISTORIC_TAG)
    ) {
      node.replace($createTextNode(node.getTextContent()));
    }
  };

  return mergeRegister(
    editor.registerNodeTransform(CodeNode, $highlightCodeNode),
    editor.registerNodeTransform(TextNode, $textTransform),
    editor.registerNodeTransform(CodeHighlightNode, $textTransform)
  );
}

export function CodeHighlightPlugin({
  localKeys,
}: {
  localKeys?: Set<NodeKey>;
} = {}) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    getShiki();
    return localKeys
      ? registerLocalCodeHighlighting(editor, localKeys)
      : registerCodeHighlighting(editor, tokenizer);
  }, [editor, localKeys]);

  return null;
}
