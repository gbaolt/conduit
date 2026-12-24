// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clientIds,
  openCanvas,
  openViewer,
  settle,
  twoPeople,
} from './canvas-editors';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Lets the writers settle their edits, and the viewer give up on text that stays missing. */
async function pass() {
  await settle();
  vi.advanceTimersByTime(5000);
  await settle();
}

describe.each(clientIds)(
  'someone who only views, while others edit (%i, %i)',
  (...ids) => {
    /** An and Binh each delete one of a row's two letters. The viewer hears of both before they do. */
    async function emptyTheRow() {
      const { server, an, binh } = await twoPeople(['ab', 'cd'], [0, 1], ids);
      server.release();
      const viewer = openViewer(server);
      await settle();
      server.hold();
      binh.caret(0, 2);
      await an.backspace();
      await binh.backspace();
      await settle();
      return { server, an, binh, viewer };
    }

    it('sees what a writer types into a row that two people emptied', async () => {
      const { server, an, binh, viewer } = await emptyTheRow();
      server.deliver('viewer');
      await settle();
      await binh.type('Z');
      server.release();
      await pass();
      await binh.type('YX');
      await pass();
      expect(binh.rows()).toEqual(['ZYX', 'cd']);
      expect(an.rows()).toEqual(binh.rows());
      expect(viewer.rows()).toEqual(binh.rows());
      expect(viewer.errors()).toEqual([]);
    });

    it('sees it when the other writer has left', async () => {
      const { server, an, binh, viewer } = await emptyTheRow();
      server.deliver('viewer');
      await settle();
      an.leave();
      await binh.type('Z');
      server.release();
      await pass();
      await binh.type('YX');
      await pass();
      expect(binh.rows()).toEqual(['ZYX', 'cd']);
      expect(viewer.rows()).toEqual(binh.rows());
      expect(viewer.errors()).toEqual([]);
      expect(viewer.timesOpened()).toBe(2);
    });

    it('sees it after opening a checkpoint in which the row is empty', async () => {
      const { server, an, binh } = await emptyTheRow();
      an.leave();
      server.prune(server.stored.length);
      await binh.type('Z');
      await settle();
      server.release();
      const late = openViewer(server);
      await pass();
      expect(binh.rows()).toEqual(['Z', 'cd']);
      expect(late.rows()).toEqual(binh.rows());
      expect(late.timesOpened()).toBe(1);
    });

    it('stays open when the writers leave text that nobody can place', async () => {
      const { server, an, binh } = await twoPeople(['a', 'cd'], [0, 1], ids);
      server.release();
      const viewer = openViewer(server);
      await settle();
      server.hold();
      await an.backspace();
      await binh.type('X');
      await settle();
      an.leave();
      binh.leave();
      server.release();
      await pass();
      const late = openViewer(server);
      const writer = openCanvas(server, 'chi', 700_000);
      await pass();
      expect(viewer.rows()).toEqual(['', 'cd']);
      expect(late.rows()).toEqual(viewer.rows());
      expect(writer.rows()).toEqual(viewer.rows());
      expect(viewer.timesOpened()).toBe(1);
      expect(late.timesOpened()).toBe(1);
    });

    it('sees one empty row after a writer clears the canvas', async () => {
      const { server, an, viewer } = await emptyTheRow();
      server.release();
      await pass();
      an.clear();
      await pass();
      await an.type('Z');
      await pass();
      expect(an.rows()).toEqual(['Z']);
      expect(viewer.rows()).toEqual(an.rows());
    });
  }
);
