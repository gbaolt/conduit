// @vitest-environment jsdom
import { CANVAS_YJS_UPDATE_MAX_BYTES } from '@conduit/contract';
import { $getRoot } from 'lexical';
import { describe, expect, it } from 'vitest';

import { $replaceCanvasContent } from '../canvas-extension';
import {
  clientIds,
  createServer,
  openCanvas,
  settle,
  twoPeople,
} from './canvas-editors';

type Person = Awaited<ReturnType<typeof twoPeople>>['an'];

const versionOf = ({ binding }: Person) =>
  binding.editor.getEditorState().toJSON() as unknown as Record<
    string,
    unknown
  >;

const restore = ({ binding }: Person, version: Record<string, unknown>) =>
  binding.editor.update(() => $replaceCanvasContent(version));

/** Every record stays in the document for good. */
const records = ({ binding }: Person) => binding.doc.getArray('moves').length;

const version = ['ab', 'cd', 'ef'];

describe.each(clientIds)('restoring a version (%i, %i)', (...ids) => {
  /** An is about to restore `version` over later edits. Binh has the caret in the row `cd`. */
  const beforeRestore = async (offset: number) => {
    const people = await twoPeople(version, [0, 2], ids);
    const { server, an, binh } = people;
    server.release();
    const saved = versionOf(an);
    await an.type('X');
    await an.enter();
    await settle();
    expect(binh.rows()).toEqual(['abX', '', 'cd', 'ef']);
    binh.caret(1, offset);
    an.undoManager.stopCapturing();
    await settle();
    server.hold();
    return { ...people, saved };
  };

  it('shows the version to both and records no moves', async () => {
    const { an, binh, meet, saved } = await beforeRestore(1);
    const before = records(an);
    restore(an, saved);
    await settle();
    await meet();
    expect(an.rows()).toEqual(version);
    expect(records(an)).toBe(before);

    await binh.type('L');
    await meet();
    expect(binh.rows().join('')).toContain('L');
  });

  it('keeps a letter typed during the restore in a row of its own', async () => {
    const { an, binh, meet, saved } = await beforeRestore(1);
    restore(an, saved);
    await binh.type('L');
    expect(await meet()).toEqual(['L', ...version]);
  });

  it('shows the text once when someone presses Enter during the restore', async () => {
    const { an, binh, meet, saved } = await beforeRestore(1);
    restore(an, saved);
    await binh.enter();
    expect(await meet()).toEqual(version);
  });

  it('shows the text once when someone joins two rows during the restore', async () => {
    const { an, binh, meet, saved } = await beforeRestore(0);
    restore(an, saved);
    await binh.backspace();
    expect(await meet()).toEqual(version);
  });

  it('gives the text back once after an undo, and the version again after a redo', async () => {
    const { server, an, binh, meet, saved } = await beforeRestore(1);
    server.release();
    restore(an, saved);
    await settle();
    await an.undo();
    await meet();
    expect(binh.rows()).toEqual(['abX', '', 'cd', 'ef']);

    an.undoManager.redo();
    await settle();
    await meet();
    expect(binh.rows()).toEqual(version);
  });

  it('gives the text back once, with the new row, when an Enter crosses the restore and its undo', async () => {
    const { an, binh, meet, saved } = await beforeRestore(1);
    restore(an, saved);
    await binh.enter();
    await an.undo();
    expect(await meet()).toEqual(['abX', 'c', 'd', 'ef']);
  });

  it('replaces edits of the same person that were not sent yet', async () => {
    const { server, an, meet, saved } = await beforeRestore(1);
    const before = records(an);
    server.sent.length = 0;
    void an.type('Y');
    void an.type('Z');
    restore(an, saved);
    expect(server.sent).toEqual([]);
    await settle();
    await meet();
    expect(an.rows()).toEqual(version);
    expect(records(an)).toBe(before);
  });

  it('records no moves when the editor commits the restore with an earlier edit', async () => {
    const { an, meet, saved } = await beforeRestore(1);
    const before = records(an);
    an.binding.editor.update(() => {
      $getRoot().getFirstChildOrThrow().remove();
    });
    restore(an, saved);
    await settle();
    await meet();
    expect(an.rows()).toEqual(version);
    expect(records(an)).toBe(before);
  });

  it('still records the moves of an Enter after the restore', async () => {
    const { an, binh, meet, saved } = await beforeRestore(1);
    restore(an, saved);
    await settle();
    await meet();
    for (const person of [an, binh]) person.caret(1, 1);
    await an.enter();
    await binh.enter();
    expect(await meet()).toEqual(['ab', 'c', 'd', 'ef']);
  });
});

describe('restoring a version larger than one update can be', () => {
  /** The text of `row`, 2,000 times. */
  const makeLarge = (version: Record<string, unknown>) => {
    const { root } = version as { root: { children: unknown[] } };
    const [row] = root.children;
    const children = Array.from({ length: 2000 }, () => row);
    return { ...version, root: { ...root, children } };
  };

  const restoreLarge = async () => {
    const people = await twoPeople(['one row of the old version'], [0, 0]);
    people.server.release();
    await settle();
    const before = people.server.stored.length;
    restore(people.an, makeLarge(versionOf(people.an)));
    await people.an.type('new ');
    await settle();
    return { ...people, before };
  };

  it('shows it to everyone, and live editing goes on', async () => {
    const { server, an, binh, meet } = await restoreLarge();
    await meet();
    expect(binh.rows()).toHaveLength(2000);
    for (const { row } of server.stored) {
      const { byteLength } = row.update as Uint8Array;
      expect(byteLength).toBeLessThanOrEqual(CANVAS_YJS_UPDATE_MAX_BYTES);
    }

    binh.caret(1999, 0);
    await binh.type('L');
    await meet();
    expect(an.rows().at(-1)).toBe('Lone row of the old version');
  });

  it('removes nothing when the person leaves before all of it is sent', async () => {
    const { server, before } = await restoreLarge();
    const cut = createServer();
    cut.stored.push(...server.stored.slice(0, before + 1));
    const chi = openCanvas(cut, 'chi', 3);
    await settle();
    expect(chi.errors).toEqual([]);
    expect(chi.rows()).toContain('one row of the old version');
    expect(chi.rows().length).toBeGreaterThan(100);
  });
});
