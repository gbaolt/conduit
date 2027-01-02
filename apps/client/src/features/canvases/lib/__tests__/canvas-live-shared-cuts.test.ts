// @vitest-environment jsdom
import { $getRoot } from 'lexical';
import { expect, it } from 'vitest';

import { clientIds, createServer, openCanvas, settle } from './canvas-editors';

/** People whose edits reach each other only in `meet`. */
async function openTogether(rows: string[], ids: readonly number[]) {
  const server = createServer();
  const people = ids.map((id, i) => {
    const person = openCanvas(server, `person ${i}`, id);
    return {
      ...person,
      /** Deletes the letters from `start` to `end`, as an undo step of its own. */
      cut: async (row: number, start: number, end: number) => {
        person.undoManager.stopCapturing();
        person.binding.editor.update(
          () => {
            const text = $getRoot().getAllTextNodes()[row]!;
            text.select(start, end).removeText();
          },
          { discrete: true }
        );
        await settle();
        person.undoManager.stopCapturing();
      },
      redo: async () => {
        person.undoManager.redo();
        await settle();
      },
    };
  });
  await settle();
  people[0]!.write(rows);
  await settle();
  people[0]!.undoManager.clear();
  server.hold();
  const meet = async () => {
    server.release();
    await settle();
    await settle();
    server.hold();
    const [first, ...others] = people.map((person) => person.rows());
    for (const { errors } of people) expect(errors).toEqual([]);
    for (const other of others) expect(other).toEqual(first);
    return first;
  };
  return { server, people, meet };
}

type Together = Awaited<ReturnType<typeof openTogether>>;
type Two = [Together['people'][number], Together['people'][number]];
type Three = [...Two, Together['people'][number]];

it.each(clientIds)(
  'brings a letter back once both people who deleted it undo (%i, %i)',
  async (...ids) => {
    const { people, meet } = await openTogether(['abc'], ids);
    const [an, binh] = people as Two;
    await an.cut(0, 1, 2);
    await binh.cut(0, 1, 2);
    expect(await meet()).toEqual(['ac']);

    await an.undo();
    expect(await meet()).toEqual(['ac']);
    await binh.undo();
    expect(await meet()).toEqual(['abc']);
  }
);

it.each(clientIds)(
  'brings back only the letters that nobody else deleted (%i, %i)',
  async (...ids) => {
    const { people, meet } = await openTogether(['abcd'], ids);
    const [an, binh] = people as Two;
    await an.cut(0, 1, 3);
    await binh.cut(0, 1, 2);
    expect(await meet()).toEqual(['ad']);

    await an.undo();
    expect(await meet()).toEqual(['acd']);
    await binh.undo();
    expect(await meet()).toEqual(['abcd']);
  }
);

it.each(clientIds)(
  'keeps a letter away when its undo crosses the other deletion (%i, %i)',
  async (...ids) => {
    const { people, meet } = await openTogether(['abc'], ids);
    const [an, binh] = people as Two;
    await an.cut(0, 1, 2);
    await an.undo();
    await binh.cut(0, 1, 2);
    expect(await meet()).toEqual(['ac']);

    await binh.undo();
    expect(await meet()).toEqual(['abc']);
  }
);

it.each(clientIds)(
  'brings back one copy when both undo before they see each other (%i, %i)',
  async (...ids) => {
    const { people, meet } = await openTogether(['abc'], ids);
    const [an, binh] = people as Two;
    await an.cut(0, 1, 2);
    await binh.cut(0, 1, 2);
    expect(await meet()).toEqual(['ac']);

    await an.undo();
    await binh.undo();
    expect(await meet()).toEqual(['abc']);
  }
);

it.each(clientIds)(
  'takes the letter away again with a redo (%i, %i)',
  async (...ids) => {
    const { people, meet } = await openTogether(['abc'], ids);
    const [an, binh] = people as Two;
    await an.cut(0, 1, 2);
    await binh.cut(0, 1, 2);
    await meet();
    await an.undo();
    await meet();
    await an.redo();
    await meet();
    await binh.undo();
    expect(await meet()).toEqual(['ac']);

    await an.undo();
    expect(await meet()).toEqual(['abc']);
    await binh.redo();
    expect(await meet()).toEqual(['ac']);
  }
);

it('takes back one edit with each undo, also when nothing comes back', async () => {
  const { people, meet } = await openTogether(['abcdef'], [900_000, 100_001]);
  const [an, binh] = people as Two;
  await an.cut(0, 4, 5);
  await an.cut(0, 1, 2);
  await binh.cut(0, 1, 2);
  expect(await meet()).toEqual(['acdf']);

  await an.undo();
  expect(await meet()).toEqual(['acdf']);
  await an.undo();
  expect(await meet()).toEqual(['acdef']);
});

it.each(clientIds)(
  'follows a shared letter that a row break moved (%i, %i)',
  async (...ids) => {
    const { people, meet } = await openTogether(['abcd'], [...ids, 500_000]);
    const [an, binh, chi] = people as Three;
    await an.cut(0, 2, 3);
    await binh.cut(0, 2, 3);
    chi.caret(0, 1);
    await chi.enter();
    expect(await meet()).toEqual(['a', 'bd']);

    await an.undo();
    expect(await meet()).toEqual(['a', 'bd']);
    await binh.undo();
    expect(await meet()).toEqual(['a', 'bcd']);
  }
);

it('brings a letter back when the last of three people undoes', async () => {
  const ids = [900_000, 100_001, 500_000];
  const { people, meet } = await openTogether(['abcde'], ids);
  const [an, binh, chi] = people as Three;
  await an.cut(0, 1, 3);
  await binh.cut(0, 2, 4);
  await chi.cut(0, 2, 3);
  expect(await meet()).toEqual(['ae']);

  await chi.undo();
  expect(await meet()).toEqual(['ae']);
  await an.undo();
  expect(await meet()).toEqual(['abe']);
  await binh.undo();
  expect(await meet()).toEqual(['abcde']);
});

it('loses no text when three people undo before they see each other', async () => {
  const ids = [900_000, 100_001, 500_000];
  const { people, meet } = await openTogether(['abcde'], ids);
  for (const person of people) await person.cut(0, 1, 3);
  expect(await meet()).toEqual(['ade']);

  for (const person of people) await person.undo();
  expect(await meet()).toEqual(['abcde']);
});

it.each(clientIds)(
  'brings a row back once both people who removed it undo (%i, %i)',
  async (...ids) => {
    const { people, meet } = await openTogether(['ab', 'cd', 'ef'], ids);
    const [an, binh] = people as Two;
    await an.removeRow(1);
    await binh.removeRow(1);
    expect(await meet()).toEqual(['ab', 'ef']);

    await an.undo();
    expect(await meet()).toEqual(['ab', 'ef']);
    await binh.undo();
    expect(await meet()).toEqual(['ab', 'cd', 'ef']);
  }
);

it('keeps a letter away for someone who closed the canvas', async () => {
  const { server, people, meet } = await openTogether(
    ['abc'],
    [900_000, 100_001]
  );
  const [an, binh] = people as Two;
  await an.cut(0, 1, 2);
  await binh.cut(0, 1, 2);
  await meet();
  server.release();
  binh.leave();
  await settle();

  await an.undo();
  await settle();
  const late = openCanvas(server, 'late', 300_000);
  await settle();
  expect([an.rows(), late.rows()]).toEqual([['ac'], ['ac']]);
});

it('puts letters back in order when one undo crossed a deletion in the same row', async () => {
  const { server, people, meet } = await openTogether(
    ['abcdef', 'gh', 'z'],
    [900_000, 100_001]
  );
  const [an, binh] = people as Two;
  await an.cut(1, 0, 2);
  await an.undo();
  await binh.cut(1, 0, 1);
  server.deliver('person 0');
  await settle();
  await binh.undo();
  expect(await meet()).toEqual(['abcdef', 'gh', 'z']);
});

it('brings back one copy of a letter that two undone row breaks had moved', async () => {
  const ids = [900_000, 100_001, 500_000];
  const { server, people, meet } = await openTogether(['ab', 'z'], ids);
  const [an, binh, chi] = people as Three;
  for (const person of [chi, an]) {
    person.caret(1, 0);
    await person.enter();
    await person.undo();
  }
  server.deliver('person 2');
  await settle();
  await binh.cut(1, 0, 1);
  server.deliver('person 2');
  await settle();
  server.deliver('person 0');
  await settle();
  expect(await meet()).toEqual(['ab', '']);

  await binh.undo();
  expect(await meet()).toEqual(['ab', 'z']);
});
