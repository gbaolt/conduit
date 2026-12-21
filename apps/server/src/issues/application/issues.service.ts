import { createHash, createHmac } from 'node:crypto';

import {
  checkChannel,
  type CreateIssueInput,
  type DeleteIssueInput,
  type EnableIssuesInput,
  type GetIssueInput,
  type Issue,
  type IssueChange,
  type IssueHistoryInput,
  type ListIssuesInput,
  type PreviewIssueInput,
  type UpdateIssueInput,
} from '@conduit/contract';
import { Inject, Injectable } from '@nestjs/common';

import type { RoomViewer } from '@/rooms/application/rooms.service';

import { issueError } from '../domain/issue-errors';
import {
  type IssueChanges,
  type IssueRoom,
  IssuesRepository,
  type IssuesSession,
} from '../domain/issues.repository';
import { IssueEventsService } from './issue-events.service';

export const ISSUE_PREVIEW_SECRET = Symbol('IssuePreviewSecret');

function compareKeys(a: string, b: string) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function labelSet(labels: CreateIssueInput['fields']['labels']) {
  return labels
    .map(({ name, color }) => ({
      name: name.trim().normalize('NFKC').toLowerCase(),
      color: color.toLowerCase(),
    }))
    .sort((a, b) => compareKeys(a.name, b.name));
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.entries(value)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => compareKeys(a, b))
    .map(([key, value]) => `${JSON.stringify(key)}:${canonical(value)}`)
    .join(',')}}`;
}

@Injectable()
export class IssuesService {
  constructor(
    @Inject(IssuesRepository) private readonly issues: IssuesRepository,
    @Inject(IssueEventsService) private readonly events: IssueEventsService,
    @Inject(ISSUE_PREVIEW_SECRET) private readonly previewSecret: string
  ) {}

  private async viewer(tx: IssuesSession, viewer: RoomViewer) {
    const workspaceRole = await tx.role(viewer);
    if (!workspaceRole) throw issueError('NOT_FOUND');
    return { ...viewer, workspaceRole };
  }

  private async room(
    tx: IssuesSession,
    viewer: RoomViewer,
    roomId: string,
    action: 'view' | 'post' | 'editTabs' = 'view'
  ) {
    const room = await tx.room(viewer, roomId, action === 'editTabs');
    if (!room || checkChannel('view', viewer.workspaceRole, room.policy))
      throw issueError('NOT_FOUND');
    if (room.policy.kind !== 'channel') throw issueError('FORBIDDEN');
    const denial = checkChannel(
      action === 'post' ? 'sendMessage' : action,
      viewer.workspaceRole,
      room.policy
    );
    if (denial)
      throw issueError(denial === 'CHANNEL_ARCHIVED' ? denial : 'FORBIDDEN');
    return room;
  }

  private async load(
    tx: IssuesSession,
    viewer: RoomViewer,
    input: GetIssueInput,
    write = false
  ) {
    if (write && 'id' in input && tx.loadForWrite) {
      const loaded = await tx.loadForWrite(viewer, input.id);
      if (!loaded) throw issueError('NOT_FOUND');
      if (!loaded.workspaceRole) throw issueError('NOT_FOUND');
      const activeViewer = { ...viewer, workspaceRole: loaded.workspaceRole };
      if (checkChannel('view', activeViewer.workspaceRole, loaded.room.policy))
        throw issueError('NOT_FOUND');
      if (loaded.room.policy.kind !== 'channel') throw issueError('FORBIDDEN');
      const denial = checkChannel(
        'sendMessage',
        activeViewer.workspaceRole,
        loaded.room.policy
      );
      if (denial)
        throw issueError(denial === 'CHANNEL_ARCHIVED' ? denial : 'FORBIDDEN');
      if (loaded.stored.deletedAt) throw issueError('NOT_FOUND');
      return { ...loaded.stored, room: loaded.room, viewer: activeViewer };
    }
    const stored = await tx.find(viewer, input, write);
    if (!stored) throw issueError('NOT_FOUND');
    viewer = await this.viewer(tx, viewer);
    const room = await this.room(
      tx,
      viewer,
      stored.issue.roomId,
      write ? 'post' : 'view'
    );
    if (stored.deletedAt) throw issueError('NOT_FOUND');
    return { ...stored, room, viewer };
  }

  private async redact(
    tx: IssuesSession,
    viewer: RoomViewer,
    issue: Issue
  ): Promise<Issue> {
    if (!issue.sourceMessageId) return issue;
    const [visible] = await tx.redactSources(viewer, [issue]);
    return visible!;
  }

  private enabled(room: IssueRoom) {
    if (!room.prefix) throw issueError('ISSUES_DISABLED');
  }

  private async assignee(
    tx: IssuesSession,
    viewer: RoomViewer,
    room: IssueRoom,
    userId?: string | null
  ) {
    if (userId && !(await tx.assignable(viewer, room, userId)))
      throw issueError('INVALID_ASSIGNEE');
  }

  enable(viewer: RoomViewer, input: EnableIssuesInput) {
    return this.issues.transaction(async (tx) => {
      viewer = await this.viewer(tx, viewer);
      return tx.enable(
        viewer,
        input,
        await this.room(tx, viewer, input.roomId, 'editTabs')
      );
    });
  }

  get(viewer: RoomViewer, input: GetIssueInput) {
    return this.issues.transaction(async (tx) => {
      const loaded = await this.load(tx, viewer, input);
      return this.redact(tx, loaded.viewer, loaded.issue);
    });
  }

  list(viewer: RoomViewer, input: ListIssuesInput) {
    return this.issues.transaction(async (tx) => {
      viewer = await this.viewer(tx, viewer);
      if (input.roomId) await this.room(tx, viewer, input.roomId);
      const page = await tx.list(viewer, input);
      return { ...page, issues: await tx.redactSources(viewer, page.issues) };
    });
  }

  history(viewer: RoomViewer, input: IssueHistoryInput) {
    return this.issues.transaction(async (tx) => {
      await this.load(tx, viewer, { id: input.id });
      return tx.history(input);
    });
  }

  private async source(
    tx: IssuesSession,
    viewer: RoomViewer,
    input: PreviewIssueInput
  ) {
    const source = await tx.source(viewer, input.sourceMessageId, true);
    if (!source) throw issueError('NOT_FOUND');
    const room = await tx.room(viewer, source.roomId);
    if (!room || checkChannel('view', viewer.workspaceRole, room.policy))
      throw issueError('NOT_FOUND');
    return source;
  }

  private confirmation(
    viewer: RoomViewer,
    input: PreviewIssueInput,
    sourceRevision: string
  ) {
    return createHmac('sha256', this.previewSecret)
      .update(
        canonical({
          userId: viewer.userId,
          organizationId: viewer.organizationId,
          ...input,
          sourceRevision,
        })
      )
      .digest('hex');
  }

  preview(viewer: RoomViewer, input: PreviewIssueInput) {
    return this.issues.transaction(async (tx) => {
      viewer = await this.viewer(tx, viewer);
      const room = await this.room(tx, viewer, input.roomId, 'post');
      this.enabled(room);
      await this.assignee(tx, viewer, room, input.fields.assigneeId);
      const source = await this.source(tx, viewer, input);
      return {
        roomId: input.roomId,
        fields: input.fields,
        confirmation: this.confirmation(viewer, input, source.revision),
      };
    });
  }

  async create(viewer: RoomViewer, input: CreateIssueInput) {
    const result = await this.issues.transaction(async (tx) => {
      viewer = await this.viewer(tx, viewer);
      const room = await this.room(tx, viewer, input.roomId, 'post');
      this.enabled(room);
      const hash = createHash('sha256')
        .update(
          canonical({
            roomId: input.roomId,
            fields: input.fields,
            sourceMessageId: input.sourceMessageId ?? null,
          })
        )
        .digest('hex');
      const previous = await tx.findRequest(viewer, input.requestKey);
      if (previous) {
        await this.room(tx, viewer, input.roomId, 'post');
        await this.room(tx, viewer, previous.issue.roomId, 'post');
        if (previous.requestHash !== hash)
          throw issueError('REQUEST_KEY_REUSED');
        if (previous.deletedAt) throw issueError('NOT_FOUND');
        return {
          issue: await this.redact(tx, viewer, previous.issue),
          created: false,
        };
      }
      if (input.sourceMessageId) {
        const preview = {
          roomId: input.roomId,
          fields: input.fields,
          sourceMessageId: input.sourceMessageId,
        };
        const source = await this.source(tx, viewer, preview);
        if (
          (source.roomId !== input.roomId || input.confirmation) &&
          input.confirmation !==
            this.confirmation(viewer, preview, source.revision)
        )
          throw issueError('PREVIEW_REQUIRED');
      }
      const currentRoom = await this.room(tx, viewer, input.roomId, 'post');
      this.enabled(currentRoom);
      await this.assignee(tx, viewer, currentRoom, input.fields.assigneeId);
      const changes = Object.fromEntries(
        Object.entries(input.fields).map(([field, after]) => [
          field,
          { before: null, after },
        ])
      );
      const issue = await tx.create(viewer, input, hash, changes);
      return { issue: await this.redact(tx, viewer, issue), created: true };
    });
    if (result.created) await this.publish('created', result.issue, null);
    return result.issue;
  }

  async update(viewer: RoomViewer, input: UpdateIssueInput) {
    const result = await this.issues.transaction(async (tx) => {
      const {
        issue,
        room,
        viewer: activeViewer,
      } = await this.load(tx, viewer, { id: input.id }, true);
      if (issue.revision !== input.expectedRevision)
        throw issueError('ISSUE_CONFLICT', {
          current: await this.redact(tx, activeViewer, issue),
        });
      const { labels, ...patch } = input.patch;
      if (
        patch.assigneeId !== undefined &&
        patch.assigneeId !== issue.assigneeId
      )
        await this.assignee(tx, activeViewer, room, patch.assigneeId);
      const changes: IssueChanges = {};
      for (const [field, after] of Object.entries(patch)) {
        if (after === undefined) continue;
        const before = issue[field as keyof Issue];
        if (before !== after) changes[field] = { before, after };
      }
      if (labels) {
        const before = labelSet(issue.labels);
        const after = labelSet(labels);
        if (canonical(before) !== canonical(after))
          changes.labels = { before, after };
      }
      const updated = Object.keys(changes).length
        ? await tx.update(
            activeViewer,
            changes.labels ? input : { ...input, patch },
            changes
          )
        : issue;
      return {
        issue: await this.redact(tx, activeViewer, updated),
        before: issue.assigneeId,
        changed: updated.revision !== issue.revision,
      };
    });
    if (result.changed)
      await this.publish('updated', result.issue, result.before);
    return result.issue;
  }

  async delete(viewer: RoomViewer, input: DeleteIssueInput) {
    const issue = await this.issues.transaction(async (tx) => {
      const { issue, viewer: activeViewer } = await this.load(
        tx,
        viewer,
        { id: input.id },
        true
      );
      if (issue.revision !== input.expectedRevision)
        throw issueError('ISSUE_CONFLICT', {
          current: await this.redact(tx, activeViewer, issue),
        });
      await tx.delete(activeViewer, issue, {
        deleted: { before: false, after: true },
      });
      return { ...issue, revision: issue.revision + 1 };
    });
    await this.publish('deleted', issue, issue.assigneeId);
    return { id: issue.id, revision: issue.revision, rootId: issue.rootId };
  }

  private publish(
    kind: IssueChange['kind'],
    issue: Issue,
    before: string | null
  ) {
    return this.events.publish({
      kind,
      roomId: issue.roomId,
      issueId: issue.id,
      rootId: issue.rootId,
      revision: issue.revision,
      ...(before !== issue.assigneeId
        ? { assignment: { before, after: issue.assigneeId } }
        : {}),
    });
  }
}
