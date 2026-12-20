import { describe, expect, it } from 'vitest';

import {
  CANVAS_SNAPSHOT_MAX,
  CanvasIssueEmbedSchema,
  CanvasSnapshotSchema,
  CreateCanvasInputSchema,
  CreateCanvasVersionInputSchema,
  RestoreCanvasVersionInputSchema,
  SaveCanvasSnapshotInputSchema,
  UpdateCanvasInputSchema,
} from '../canvases';

const embed = {
  type: 'issue-embed',
  version: 1,
  format: '',
  issueId: 'issue-1',
};
const snapshotOf = (node: unknown) => ({
  root: {
    type: 'root',
    children: [{ type: 'table', children: [{ children: [node] }] }],
  },
});
const writeInputs = [
  [
    'create',
    (snapshotJson: object) =>
      CreateCanvasInputSchema.safeParse({ snapshotJson }),
  ],
  [
    'update',
    (snapshotJson: object) =>
      UpdateCanvasInputSchema.safeParse({ canvasId: 'c', snapshotJson }),
  ],
  [
    'save',
    (snapshotJson: object) =>
      SaveCanvasSnapshotInputSchema.safeParse({
        canvasId: 'c',
        snapshotJson,
        markdown: '[Issue](conduit-issue:issue-1)',
        contentHash: 'a'.repeat(64),
      }),
  ],
  [
    'version',
    (snapshotJson: object) =>
      CreateCanvasVersionInputSchema.safeParse({
        canvasId: 'c',
        snapshotJson,
        markdown: '',
      }),
  ],
  [
    'restore safety version',
    (currentSnapshotJson: object) =>
      RestoreCanvasVersionInputSchema.safeParse({
        canvasId: 'c',
        versionId: 'v',
        currentSnapshotJson,
      }),
  ],
] as const;

describe('canvas issue references', () => {
  it.each(['', 'left', 'start', 'center', 'right', 'end', 'justify'])(
    'accepts DecoratorBlockNode alignment %j',
    (format) => {
      const node = { ...embed, format };
      expect(CanvasIssueEmbedSchema.parse(node)).toEqual(node);
      expect(CanvasSnapshotSchema.parse(snapshotOf(node))).toEqual(
        snapshotOf(node)
      );
    }
  );

  it.each([
    { ...embed, issueId: '' },
    { ...embed, issueId: 1 },
    { ...embed, issueId: undefined },
    { ...embed, version: 2 },
    { ...embed, format: undefined },
    { ...embed, format: 'unsupported' },
    ...[
      'title',
      'key',
      'status',
      'description',
      'priority',
      'assigneeId',
      'labels',
      'url',
      'children',
      'metadata',
    ].map((field) => ({ ...embed, [field]: 'private issue data' })),
  ])('rejects malformed or expanded issue nodes: %j', (node) => {
    expect(CanvasIssueEmbedSchema.safeParse(node).success).toBe(false);
    expect(CanvasSnapshotSchema.safeParse(snapshotOf(node)).success).toBe(
      false
    );
  });

  it.each(writeInputs)(
    '%s rejects cached issue data at any nesting depth',
    (_name, parse) => {
      expect(parse(snapshotOf(embed)).success).toBe(true);
      expect(
        parse(snapshotOf({ ...embed, title: 'Private title' })).success
      ).toBe(false);
      expect(
        parse({
          arbitrary: [
            { payload: { ...embed, data: { title: 'Private title' } } },
          ],
        }).success
      ).toBe(false);
    }
  );

  it('preserves unrelated and older snapshot shapes unchanged', () => {
    const snapshot = {
      root: {
        children: [
          { type: 'message-embed', version: 1, messageId: 'm', format: '' },
          {
            type: 'custom-node',
            title: 'Canvas content',
            metadata: { arbitrary: true },
          },
          { text: 'Legacy text without node attributes' },
        ],
      },
      arbitrary: 'existing extension data',
    };
    expect(CanvasSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(CanvasSnapshotSchema.parse({})).toEqual({});
  });

  it('retains the snapshot size limit', () => {
    expect(
      CanvasSnapshotSchema.safeParse({ text: 'x'.repeat(CANVAS_SNAPSHOT_MAX) })
        .success
    ).toBe(false);
  });
});
