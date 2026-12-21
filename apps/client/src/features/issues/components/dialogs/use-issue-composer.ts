'use client';

import type {
  CreateIssueInput,
  Issue,
  IssueFields,
  IssueStatus,
  PreviewIssueInput,
} from '@conduit/contract';
import { toast } from '@conduit/ui/components/toast';
import { ORPCError } from '@orpc/client';
import { useEffect, useState } from 'react';

import { useCreateIssue, usePreviewIssue } from '@/services/issues/hooks';

import { useIssueDestinations } from './issue-destination-select';
import { getIssueFilingDraft, setIssueFilingDraft } from './issue-filing-store';

/** The message an issue is filed from, with the text that prefills the draft. */
export type IssueComposerSource = {
  messageId: string;
  roomId: string;
  roomKind: 'channel' | 'dm';
  roomName: string;
  initialTitle?: string;
  initialDescription?: string;
};

/** What the server will post, and the token that lets `create` post exactly that. */
export type IssuePreview = {
  roomId: string;
  channelName: string;
  issuePrefix: string;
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

const labelsEqual = (a: IssueFields['labels'], b: IssueFields['labels']) =>
  a.length === b.length &&
  a.every(
    (label, index) =>
      label.name === b[index]?.name && label.color === b[index]?.color
  );

function patchChangesFields(current: IssueFields, patch: Partial<IssueFields>) {
  for (const key of Object.keys(patch) as (keyof IssueFields)[]) {
    if (key === 'labels') {
      if (patch.labels && !labelsEqual(current.labels, patch.labels)) {
        return true;
      }
    } else if (current[key] !== patch[key]) {
      return true;
    }
  }
  return false;
}

/**
 * The draft, the chosen channel and the preview. Filing a message into another room previews first, and any
 * change to the draft or the channel drops the preview, so a stale confirmation is never sent.
 */
export function useIssueComposer({
  roomId,
  source,
  status,
  onCreated,
}: {
  roomId?: string;
  source?: IssueComposerSource;
  status?: IssueStatus;
  onCreated: (issue: Issue) => void;
}) {
  const create = useCreateIssue();
  const previewIssue = usePreviewIssue();
  const destinations = useIssueDestinations();
  // Filing from a message resumes the draft a remounted message row left behind.
  const [saved] = useState(() =>
    source ? getIssueFilingDraft(source.messageId) : undefined
  );
  const [requestKey, setRequestKey] = useState(
    () => saved?.requestKey ?? crypto.randomUUID()
  );
  const [chosenDestination, setChosenDestination] = useState<string | null>(
    saved?.chosenDestination ?? null
  );
  const destination =
    chosenDestination ??
    roomId ??
    (source?.roomKind === 'channel' &&
    destinations.some((channel) => channel.id === source.roomId)
      ? source.roomId
      : '');
  const destinationChannel = destinations.find(
    (channel) => channel.id === destination
  );
  const [fields, setFields] = useState<IssueFields>(
    () =>
      saved?.fields ?? {
        ...emptyFields,
        status: status ?? emptyFields.status,
        title: source?.initialTitle ?? '',
        description: source?.initialDescription ?? '',
      }
  );
  const [preview, setPreview] = useState<IssuePreview | null>(
    saved?.preview ?? null
  );
  const messageId = source?.messageId;
  useEffect(() => {
    if (messageId)
      setIssueFilingDraft(messageId, {
        fields,
        chosenDestination,
        preview,
        requestKey,
      });
  }, [messageId, fields, chosenDestination, preview, requestKey]);
  const [titleMissing, setTitleMissing] = useState(false);
  const [channelMissing, setChannelMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const crossRoom = Boolean(source) && destination !== source?.roomId;
  const pending = create.isPending || previewIssue.isPending;

  const change = (patch: Partial<IssueFields>) => {
    if (pending || !patchChangesFields(fields, patch)) return;
    if ('title' in patch) setTitleMissing(false);
    setPreview(null);
    setError(null);
    setRequestKey(crypto.randomUUID());
    setFields((current) => ({ ...current, ...patch }));
  };
  const changeDestination = (next: string) => {
    if (pending || next === destination) return;
    setChosenDestination(next);
    setChannelMissing(false);
    setPreview(null);
    setError(null);
    setRequestKey(crypto.randomUUID());
    setFields((current) => ({ ...current, assigneeId: null, labels: [] }));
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
      const channel = destinationChannel;
      const input: PreviewIssueInput = {
        roomId: destination,
        sourceMessageId: source.messageId,
        fields: draft,
      };
      previewIssue.mutate(input, {
        onSuccess: (result) =>
          setPreview({
            ...result,
            channelName: channel?.name ?? '',
            issuePrefix: channel?.issuePrefix ?? '',
          }),
        onError: fail,
      });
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
    destinationChannel,
    fields,
    preview,
    crossRoom,
    titleMissing,
    channelMissing: channelMissing && !destination,
    error,
    pending,
    change,
    changeDestination,
    back,
    submit,
    confirm,
  };
}
