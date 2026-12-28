import { BlockWithAlignableContents } from '@lexical/react/LexicalBlockWithAlignableContents';
import {
  DecoratorBlockNode,
  type SerializedDecoratorBlockNode,
} from '@lexical/react/LexicalDecoratorBlockNode';
import type {
  EditorConfig,
  ElementFormatType,
  LexicalEditor,
  LexicalNode,
  NodeKey,
  Spread,
} from 'lexical';
import { createContext, type JSX, type ReactNode, use } from 'react';

/**
 * Only the issue's id: its key, title and status load for each viewer with their own access, so an issue they
 * cannot read never reaches the shared document, its history, the clipboard or an export.
 */
export type SerializedIssueEmbedNode = Spread<
  { type: 'issue-embed'; version: 1; issueId: string },
  SerializedDecoratorBlockNode
>;

/** Draws an embedded issue. The editor's host provides it, since the editor kit cannot load issues. */
export const IssueEmbedRenderer = createContext<(issueId: string) => ReactNode>(
  () => null
);

function IssueEmbedBlock({
  className,
  format,
  nodeKey,
  issueId,
}: {
  className: { base: string; focus: string };
  format: ElementFormatType | null;
  nodeKey: NodeKey;
  issueId: string;
}) {
  const render = use(IssueEmbedRenderer);
  return (
    <BlockWithAlignableContents
      className={className}
      format={format}
      nodeKey={nodeKey}
    >
      {render(issueId)}
    </BlockWithAlignableContents>
  );
}

export class IssueEmbedNode extends DecoratorBlockNode {
  __issueId: string;

  static getType(): string {
    return 'issue-embed';
  }

  static clone(node: IssueEmbedNode): IssueEmbedNode {
    return new IssueEmbedNode(node.__issueId, node.__format, node.__key);
  }

  static importJSON(serialized: SerializedIssueEmbedNode): IssueEmbedNode {
    return $createIssueEmbedNode(serialized.issueId).updateFromJSON(serialized);
  }

  constructor(issueId: string, format?: ElementFormatType, key?: NodeKey) {
    super(format, key);
    this.__issueId = issueId;
  }

  exportJSON(): SerializedIssueEmbedNode {
    return {
      type: 'issue-embed',
      version: 1,
      format: this.__format,
      issueId: this.__issueId,
    };
  }

  getIssueId(): string {
    return this.__issueId;
  }

  updateDOM(): false {
    return false;
  }

  decorate(_editor: LexicalEditor, config: EditorConfig): JSX.Element {
    const theme = config.theme.embedBlock ?? {};
    return (
      <IssueEmbedBlock
        className={{ base: theme.base ?? '', focus: theme.focus ?? '' }}
        format={this.__format}
        nodeKey={this.getKey()}
        issueId={this.__issueId}
      />
    );
  }
}

export function $createIssueEmbedNode(issueId: string) {
  return new IssueEmbedNode(issueId);
}

export function $isIssueEmbedNode(
  node: LexicalNode | null | undefined
): node is IssueEmbedNode {
  return node instanceof IssueEmbedNode;
}
