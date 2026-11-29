import { expect, it, vi } from 'vitest';
import { applyUpdate, Doc } from 'yjs';

import {
  type CanvasSyncBatch,
  createCanvasSyncWriters,
} from './canvas-sync-writers';

it('waits for the current response and merges queued edits with their original times', async () => {
  let finishFirstRequest = () => {};
  const firstResponse = new Promise<void>((resolve) => {
    finishFirstRequest = resolve;
  });
  const send = vi
    .fn<(batch: CanvasSyncBatch) => Promise<void>>()
    .mockResolvedValue(undefined)
    .mockReturnValueOnce(firstResponse);
  const [writer] = createCanvasSyncWriters([send], 50);
  if (!writer) throw new Error('Missing test writer.');
  const receiver = new Doc();
  try {
    writer.edit('a', 0);
    const first = writer.flush(0);
    writer.edit('b', 50);
    writer.flush(50);
    writer.edit('c', 100);
    writer.flush(100);
    expect(send).toHaveBeenCalledTimes(1);

    finishFirstRequest();
    await first;
    await writer.flush(125);
    expect(send.mock.calls.map(([batch]) => batch.editTimes)).toEqual([
      [0],
      [50, 100],
    ]);

    writer.edit('d', 150);
    writer.flush(150);
    expect(send).toHaveBeenCalledTimes(2);
    await writer.flush(175);
    for (const [batch] of send.mock.calls) applyUpdate(receiver, batch.update);
    expect(receiver.getText('probe').toString()).toBe('abcd');
    expect(writer.hasWork()).toBe(false);
  } finally {
    finishFirstRequest();
    await writer.close();
    receiver.destroy();
  }
});

it('gives writers distinct clients editing one shared document', async () => {
  const sent: CanvasSyncBatch[] = [];
  const send = async (batch: CanvasSyncBatch) => {
    sent.push(batch);
  };
  const writers = createCanvasSyncWriters([send, send, send], 50);
  const [first, second, third] = writers;
  if (!first || !second || !third) throw new Error('Missing test writers.');
  const receiver = new Doc();
  try {
    first.edit('a', 0);
    second.edit('b', 1);
    third.edit('c', 2);
    await Promise.all(writers.map((writer) => writer.flush(3)));

    expect(new Set(sent.map((batch) => batch.clientId)).size).toBe(3);
    for (const batch of sent.slice(1).reverse())
      applyUpdate(receiver, batch.update);
    expect(receiver.getText('probe').toString()).toBe('');
    for (const batch of sent) applyUpdate(receiver, batch.update);
    expect(receiver.getText('probe').toString()).toBe('abc');
  } finally {
    await Promise.all(writers.map((writer) => writer.close()));
    receiver.destroy();
  }
});
