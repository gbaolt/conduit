'use client';

import type {
  CreateIssueInput,
  Issue,
  IssueFields,
  PreviewIssueInput,
} from '@conduit/contract';
import { toast } from '@conduit/ui/components/toast';
import { ORPCError } from '@orpc/client';
import { useState } from 'react';

import { useCreateIssue, usePreviewIssue } from '@/services/issues/hooks';

import type { IssueComposerSource } from './issue-composer-dialog';

/** What the server will post, and the token that lets `create` post exactly that. */
export type IssuePreview = {
  roomId: string;
  fields: IssueFields;
  confirmation: string;
};

const emptyFields: IssueFields = {
  title: '',
  description: '',
  status: 'TODO',
  priority: 'NONE',
  assigneeId: null,
  dueDate: null,
  labels: [],
};

const initialRoomId = (roomId?: string, source?: IssueComposerSource) =>
  roomId ?? (source?.roomKind === 'channel' ? source.roomId : '');

/**
 * The draft, the chosen channel and the preview. Filing a message into another room previews first, and any
 * change to the draft or the channel drops the preview, so a stale confirmation is never sent.
 */
export function useIssueComposer({
  roomId,
  source,
  onCreated,
}: {
  roomId?: string;
  source?: IssueComposerSource;
  onCreated: (issue: Issue) => void;
}) {
  const create = useCreateIssue();
  const previewIssue = usePreviewIssue();
  const [requestKey] = useState(() => crypto.randomUUID());
  const [destination, setDestination] = useState(() =>
    initialRoomId(roomId, source)
  );
  const [fields, setFields] = useState<IssueFields>(() => ({
    ...emptyFields,
    title: source?.initialTitle ?? '',
    description: source?.initialDescription ?? '',
  }));
  const [preview, setPreview] = useState<IssuePreview | null>(null);
  const [titleMissing, setTitleMissing] = useState(false);
  const [channelMissing, setChannelMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const crossRoom = Boolean(source) && destination !== source?.roomId;

  const change = (patch: Partial<IssueFields>) => {
    if ('title' in patch) setTitleMissing(false);
    setPreview(null);
    setError(null);
    setFields((current) => ({ ...current, ...patch }));
  };
  const changeDestination = (next: string) => {
    setDestination(next);
    setChannelMissing(false);
    change({ assigneeId: null, labels: [] });
  };
  const back = () => {
    setPreview(null);
    setError(null);
  };
  const fail = (failure: Error) => {
    if (failure instanceof ORPCError && failure.code === 'PREVIEW_REQUIRED')
      setPreview(null);
    setError(failure.message);
    toast.error(failure.message);
  };
  const post = (input: CreateIssueInput) =>
    create.mutate(input, { onSuccess: onCreated, onError: fail });

  const submit = () => {
    const title = fields.title.trim();
    if (!title) setTitleMissing(true);
    if (!destination) setChannelMissing(true);
    if (!title || !destination) return;
    setError(null);
    const draft = { ...fields, title };
    if (source && crossRoom) {
      const input: PreviewIssueInput = {
        roomId: destination,
        sourceMessageId: source.messageId,
        fields: draft,
      };
      previewIssue.mutate(input, { onSuccess: setPreview, onError: fail });
      return;
    }
    post({
      roomId: destination,
      fields: draft,
      requestKey,
      ...(source && { sourceMessageId: source.messageId }),
    });
  };

  const confirm = () => {
    if (!source || !preview) return;
    post({
      roomId: preview.roomId,
      fields: preview.fields,
      requestKey,
      sourceMessageId: source.messageId,
      confirmation: preview.confirmation,
    });
  };

  return {
    destination,
    fields,
    preview,
    crossRoom,
    titleMissing,
    channelMissing,
    error,
    pending: create.isPending || previewIssue.isPending,
    change,
    changeDestination,
    back,
    submit,
    confirm,
  };
}
