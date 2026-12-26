'use client';

import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@conduit/ui/components/alert';
import { Button } from '@conduit/ui/components/button';
import { toast } from '@conduit/ui/components/toast';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { IconUserPlus, IconX } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { $getNodeByKey } from 'lexical';
import { useEffect, useState } from 'react';

import { StatusButton } from '@/components/async/status-button';
import {
  $isMentionNode,
  MentionNode,
} from '@/components/editor/core/nodes/mention-node';
import { useShareCanvas } from '@/services/canvases/hooks';
import { canvasMembersQuery } from '@/services/canvases/queries';
import { useWorkspaceMembers } from '@/services/workspaces/hooks';

/**
 * Offers to share a standalone canvas with a member who was just mentioned but cannot open it.
 * Only shown to someone who can manage sharing.
 */
export function CanvasEditorSharePrompt({ canvasId }: { canvasId: string }) {
  const [editor] = useLexicalComposerContext();
  const [mentioned, setMentioned] = useState<string[]>([]);
  const { data: members } = useQuery({
    ...canvasMembersQuery(canvasId),
    enabled: mentioned.length > 0,
  });
  const { data: workspaceMembers = [] } = useWorkspaceMembers();
  const share = useShareCanvas();

  useEffect(
    () =>
      editor.registerMutationListener(
        MentionNode,
        (mutations) => {
          const ids = editor.read(() =>
            [...mutations].flatMap(([key, mutation]) => {
              const node = mutation === 'created' ? $getNodeByKey(key) : null;
              return $isMentionNode(node) ? [node.getUserId()] : [];
            })
          );
          if (ids.length === 0) return;
          setMentioned((current) => [...new Set([...current, ...ids])]);
        },
        { skipInitialization: true }
      ),
    [editor]
  );

  const shared = new Set(members?.map((member) => member.userId));
  const outsider = workspaceMembers.find(
    (member) =>
      member.status === 'active' &&
      mentioned.includes(member.userId) &&
      !shared.has(member.userId)
  );
  if (!members || !outsider) return null;

  const dismiss = () =>
    setMentioned((current) => current.filter((id) => id !== outsider.userId));

  return (
    <Alert role="status" className="mb-4 pr-32">
      <IconUserPlus />
      <AlertTitle>{outsider.name} can&apos;t open this canvas</AlertTitle>
      <AlertDescription>Share it so they can read it.</AlertDescription>
      <AlertAction className="flex items-center gap-1">
        <StatusButton
          variant="outline"
          size="sm"
          status={share.isPending ? 'loading' : 'idle'}
          onClick={() =>
            share.mutate(
              { canvasId, userIds: [outsider.userId], role: 'viewer' },
              {
                onSuccess: () => {
                  toast.success(`Shared with ${outsider.name}.`);
                  dismiss();
                },
                onError: (error) => toast.error(error.message),
              }
            )
          }
        >
          Share
        </StatusButton>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Dismiss"
          onClick={dismiss}
        >
          <IconX />
        </Button>
      </AlertAction>
    </Alert>
  );
}
