'use client';

import type { CanvasDocument } from '@conduit/contract';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $insertNodeToNearestRoot } from '@lexical/utils';
import { useQuery } from '@tanstack/react-query';
import { $getRoot, $getSelection, type LexicalNode } from 'lexical';
import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';

import {
  $createIssueEmbedNode,
  $createMessageEmbedNode,
} from '@/components/editor/blocks/embeds';
import {
  ComponentPickerMenuPlugin,
  createBlockOptions,
  createTableOptions,
  DraggableBlockPlugin,
  FloatingTextFormatToolbarPlugin,
  InsertBarPlugin,
} from '@/components/editor/blocks/menus';
import { EmojiPickerPlugin } from '@/components/editor/core/emoji';
import { FloatingLinkEditorPlugin } from '@/components/editor/core/links';
import {
  Mention,
  MentionAvatar,
  MentionContent,
  MentionFooter,
  MentionHint,
  MentionItem,
  MentionLabel,
  MentionPortal,
} from '@/components/editor/core/mentions';
import { sessionQuery } from '@/services/auth/queries';
import { useWorkspaceMembers } from '@/services/workspaces/hooks';

import { useOpenedOnce } from '../../hooks/use-opened-once';
import { CanvasCommentPopoverButton } from '../canvas-comment-popover-button';

const CanvasMessagePickerDialog = dynamic(
  () =>
    import('../canvas-message-picker-dialog').then(
      (module) => module.CanvasMessagePickerDialog
    ),
  { ssr: false }
);

const CanvasIssuePickerDialog = dynamic(
  () =>
    import('../canvas-issue-picker-dialog').then(
      (module) => module.CanvasIssuePickerDialog
    ),
  { ssr: false }
);

function $insertEmbed(embed: LexicalNode) {
  // Closing a dialog leaves the editor blurred with no active selection.
  if (!$getSelection()) $getRoot().selectEnd();
  $insertNodeToNearestRoot(embed);
}

const INSERT_BAR_QUICK = ['Check List', 'Table', 'Columns Layout'];

/** The plugins only an editor uses, loaded apart so a reader never downloads the pickers and menus. */
export function CanvasEditorEditPlugins({
  canvas,
  anchor,
  insertBarSlot,
}: {
  canvas: CanvasDocument;
  anchor: HTMLDivElement | null;
  insertBarSlot: HTMLElement | null;
}) {
  const [editor] = useLexicalComposerContext();
  const [isLinkEditMode, setIsLinkEditMode] = useState(false);
  const [pickingMessage, setPickingMessage] = useState(false);
  const pickerOpened = useOpenedOnce(pickingMessage);
  const [pickingIssue, setPickingIssue] = useState(false);
  const issuePickerOpened = useOpenedOnce(pickingIssue);
  const { data: session } = useQuery(sessionQuery);
  const { data: workspaceMembers } = useWorkspaceMembers();
  const blockOptions = useMemo(
    () =>
      createBlockOptions({
        onPickMessage: () => setPickingMessage(true),
        onPickIssue: () => setPickingIssue(true),
      }),
    []
  );
  const viewerId = session?.user.id;
  // A canvas never notifies a whole channel, so `@channel` and `@here` are not offered.
  const suggestions = useMemo(
    () =>
      (workspaceMembers ?? [])
        .filter((member) => member.status === 'active')
        .map(({ userId, name, email, image }) => ({
          id: userId,
          name,
          detail: email,
          image,
          hint: userId === viewerId ? 'You' : undefined,
        })),
    [workspaceMembers, viewerId]
  );

  return (
    <>
      <Mention source={suggestions}>
        <MentionPortal>
          <MentionContent>
            {() => (
              <MentionItem>
                <MentionAvatar />
                <MentionLabel />
                <MentionHint />
              </MentionItem>
            )}
          </MentionContent>
          <MentionFooter />
        </MentionPortal>
      </Mention>
      <EmojiPickerPlugin />
      <ComponentPickerMenuPlugin
        baseOptions={blockOptions}
        dynamicOptionsFn={createTableOptions}
      />
      <FloatingTextFormatToolbarPlugin
        anchorElem={anchor}
        setIsLinkEditMode={setIsLinkEditMode}
        trailing={canvas.access.comment && <CanvasCommentPopoverButton />}
      />
      <FloatingLinkEditorPlugin
        anchorElem={anchor}
        isLinkEditMode={isLinkEditMode}
        setIsLinkEditMode={setIsLinkEditMode}
      />
      <DraggableBlockPlugin
        anchorElem={anchor}
        baseOptions={blockOptions}
        dynamicOptionsFn={createTableOptions}
      />
      <InsertBarPlugin
        slot={insertBarSlot}
        options={blockOptions}
        quick={INSERT_BAR_QUICK}
      />
      {pickerOpened && (
        <CanvasMessagePickerDialog
          open={pickingMessage}
          onOpenChange={setPickingMessage}
          onPick={(messageId) =>
            editor.update(() =>
              $insertEmbed($createMessageEmbedNode(messageId))
            )
          }
        />
      )}
      {issuePickerOpened && (
        <CanvasIssuePickerDialog
          open={pickingIssue}
          onOpenChange={setPickingIssue}
          onPick={(issueId) =>
            editor.update(() => $insertEmbed($createIssueEmbedNode(issueId)))
          }
        />
      )}
    </>
  );
}
