// @vitest-environment jsdom
import { CanvasSnapshotSchema } from '@conduit/contract';
import { buildEditorFromExtensions } from '@lexical/extension';
import { $insertNodeToNearestRoot } from '@lexical/utils';
import { $getRoot, $nodesOfType } from 'lexical';
import { describe, expect, it } from 'vitest';

import {
  $createIssueEmbedNode,
  IssueEmbedNode,
} from '@/components/editor/blocks/nodes/issue-embed-node';

import {
  canvasExportMarkdownOf,
  canvasMarkdownOf,
  createCanvasExtension,
} from '../canvas-extension';

const ISSUE_ID = 'c7b3e1a0-0000-4000-8000-000000000042';

function canvasWithIssueEmbed() {
  const editor = buildEditorFromExtensions(
    createCanvasExtension({ snapshotJson: null, markdown: 'Launch notes' })
  );
  editor.update(
    () => {
      $getRoot().selectEnd();
      $insertNodeToNearestRoot($createIssueEmbedNode(ISSUE_ID));
    },
    { discrete: true }
  );
  return editor;
}

const embedsOf = (json: unknown) =>
  JSON.stringify(json).match(/\{[^{}]*"type":"issue-embed"[^{}]*\}/g) ?? [];

describe('issue embeds in a canvas', () => {
  it('saves only the locked reference, which the snapshot schema accepts', () => {
    const editor = canvasWithIssueEmbed();
    const snapshot = editor.getEditorState().toJSON();

    expect(embedsOf(snapshot).map((each) => JSON.parse(each))).toEqual([
      { type: 'issue-embed', version: 1, format: '', issueId: ISSUE_ID },
    ]);
    expect(
      CanvasSnapshotSchema.safeParse(
        snapshot as unknown as Record<string, unknown>
      ).success
    ).toBe(true);
    editor.dispose();
  });

  it('reloads from the saved snapshot with the same issue id', () => {
    const saved = canvasWithIssueEmbed();
    const snapshotJson = saved.getEditorState().toJSON() as unknown as Record<
      string,
      unknown
    >;
    saved.dispose();

    const reloaded = buildEditorFromExtensions(
      createCanvasExtension({ snapshotJson, markdown: '' })
    );
    const ids = reloaded.read(() =>
      $nodesOfType(IssueEmbedNode).map((node) => node.getIssueId())
    );
    expect(ids).toEqual([ISSUE_ID]);
    reloaded.dispose();
  });

  it('leaves the issue out of Markdown for search, AI and export', () => {
    const editor = canvasWithIssueEmbed();

    expect(canvasMarkdownOf(editor).trim()).toBe('Launch notes');
    const exported = canvasExportMarkdownOf(editor);
    expect(exported.trim()).toBe('Launch notes\n\nEmbedded issue');
    expect(exported).not.toContain(ISSUE_ID);
    expect(exported).not.toMatch(/\]\(|https?:|tab=issues/);
    editor.dispose();
  });

  // Copy writes each node's exportJSON, exportDOM and text content to the clipboard.
  it('copies only the reference to the clipboard, with no text or link', () => {
    const editor = canvasWithIssueEmbed();
    const { json, html, text } = editor.read(() => {
      const embed = $nodesOfType(IssueEmbedNode)[0]!;
      const { element } = embed.exportDOM(editor);
      return {
        json: embed.exportJSON(),
        html: element instanceof HTMLElement ? element.outerHTML : '',
        text: embed.getTextContent(),
      };
    });

    expect(json).toEqual({
      type: 'issue-embed',
      version: 1,
      format: '',
      issueId: ISSUE_ID,
    });
    expect(html).not.toContain(ISSUE_ID);
    expect(html).not.toMatch(/href=/);
    expect(text).toBe('');
    editor.dispose();
  });
});
