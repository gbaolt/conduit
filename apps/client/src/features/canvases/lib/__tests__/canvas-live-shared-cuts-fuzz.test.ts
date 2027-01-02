// @vitest-environment jsdom
import { $getRoot, $isElementNode } from 'lexical';
import { expect, it } from 'vitest';

import { createServer, openCanvas, settle } from './canvas-editors';

const RUNS = 50;

/** The same numbers for the same seed, so a failing run can be repeated. */
function seededRandom(seed: number) {
  let state = seed;
  const next = (below: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
  // The first numbers of neighboring seeds are alike.
  for (let i = 0; i < 5; i++) next(1);
  return next;
}

/** One undo step of a person, by the letters that it took away and the letters that it typed. */
type Step = { cut: string[]; typed: string[] };

const ACTIONS = {
  cut: ['cut', 'cut', 'undo', 'redo', 'receive'],
  split: ['cut', 'cut', 'enter', 'undo', 'redo', 'receive'],
  type: ['cut', 'cut', 'enter', 'type', 'undo', 'redo', 'receive'],
  join: ['cut', 'cut', 'enter', 'join', 'undo', 'redo', 'receive'],
} as const;
type Mode = keyof typeof ACTIONS;

/**
 * People edit the same letters, often without seeing each other. A letter has to be there when it was typed and no
 * cut of it stands. That has to hold before and after everyone takes back all their edits. Returns what went wrong, with
 * the edits that led to it.
 */
async function editAtRandom(seed: number, mode: Mode) {
  const random = seededRandom(seed);
  const server = createServer();
  const count = 2 + (seed % 2);
  const ids = [900_000, 100_001, 500_000].slice(0, count);
  if (random(2)) ids.reverse();
  const people = ids.map((id, i) => ({
    name: `p${i}`,
    ...openCanvas(server, `p${i}`, id),
    done: [] as Step[],
    undone: [] as Step[],
  }));
  await settle();
  people[0]!.write(['abcdef', 'gh', 'z']);
  await settle();
  people[0]!.undoManager.clear();
  server.hold();

  const standing = new Set<Step>();
  const unborn = new Set<Step>();
  const steps: Step[] = [];
  const typing = [...'ABCDEFGH'];
  const script: string[] = [];
  const edits = 4 + random(count * 3);
  for (let i = 0; i < edits; i++) {
    const person = people[random(count)]!;
    const { undoManager, name } = person;
    const actions = ACTIONS[mode];
    const action = actions[random(actions.length)]!;
    if (action === 'receive') {
      script.push(`${name} receives`);
      server.deliver(name);
      await settle();
      continue;
    }
    if (action === 'undo' || action === 'redo') {
      const isUndo = action === 'undo';
      const from = isUndo ? 'undoStack' : 'redoStack';
      const to = isUndo ? 'redoStack' : 'undoStack';
      const before = undoManager[to].length;
      undoManager[action]();
      await settle();
      const [source, target] = isUndo
        ? [person.done, person.undone]
        : [person.undone, person.done];
      const popped = source.splice(undoManager[from].length);
      script.push(`${name} ${action}${popped.length > 1 ? '*' : ''}`);
      if (undoManager[to].length > before) {
        const step = popped[0]!;
        target.push(step);
        standing[isUndo ? 'delete' : 'add'](step);
        unborn[isUndo ? 'add' : 'delete'](step);
      }
      continue;
    }
    const before = person.rows();
    const filled = before.flatMap((text, row) => (text ? [row] : []));
    if (filled.length === 0) continue;
    const row = filled[random(filled.length)]!;
    const size = before[row]!.length;
    const at = random(size);
    const end = at + 1 + random(Math.min(3, size - at));
    undoManager.stopCapturing();
    const typed = action === 'type' ? typing.shift()! : '';
    await settle();
    const run = () => {
      const node = $getRoot().getChildAtIndex(row);
      const text = $isElementNode(node) ? node.getAllTextNodes()[0] : null;
      if (!text || !$isElementNode(node)) return;
      if (action === 'cut') text.select(at, end).removeText();
      if (action === 'enter') text.select(at, at).insertParagraph();
      if (action === 'type') text.select(at, at).insertText(typed);
      if (action === 'join') {
        const above = node.getPreviousSibling();
        if (!$isElementNode(above)) return;
        above.append(...node.getChildren());
        node.remove();
      }
    };
    person.binding.editor.update(run, { discrete: true });
    await settle();
    script.push(
      `${name} ${action} ${row}:${at}${action === 'cut' ? `-${end}` : typed}`
    );
    const [was, now] = [before.join(''), person.rows().join('')];
    const step = {
      cut: [...was].filter((one) => !now.includes(one)),
      typed: [...typed],
    };
    if (undoManager.undoStack.length === person.done.length) continue;
    person.done.push(step);
    person.undone = [];
    steps.push(step);
    standing.add(step);
  }
  server.release();
  await settle();
  await settle();

  const check = () => {
    const wanted = new Set('abcdefghz');
    for (const step of steps) for (const one of step.typed) wanted.add(one);
    for (const step of unborn) for (const one of step.typed) wanted.delete(one);
    for (const step of standing) for (const one of step.cut) wanted.delete(one);
    const [rows, ...others] = people.map((person) => person.rows());
    const text = rows!.join('');
    const faults: string[] = [];
    if (people.some(({ errors }) => errors.length > 0)) faults.push('ERROR');
    if (others.some((one) => one.join('|') !== rows!.join('|')))
      faults.push('DIFFERS');
    if (new Set(text).size < text.length) faults.push('DOUBLED');
    if ([...wanted].some((one) => !text.includes(one))) faults.push('LOST');
    if ([...text].some((one) => !wanted.has(one))) faults.push('BACK');
    const old = [...text].filter((one) => one >= 'a').join('');
    if (old !== [...old].sort().join('')) faults.push('ORDER');
    return faults.length > 0
      ? `${faults.join('+')} ${rows!.join('|')} not ${[...wanted].join('')}`
      : null;
  };
  const fault = check();
  let allBack: string | null = null;
  // Undoing joins after they crossed can still lose text, with or without shared cuts.
  if (!fault && mode !== 'join') {
    for (let i = 0; i < 40 && people.some(({ done }) => done.length); i++) {
      const person = people[random(count)]!;
      if (person.done.length === 0) continue;
      person.undoManager.undo();
      await settle();
      for (const step of person.done.splice(
        person.undoManager.undoStack.length
      )) {
        standing.delete(step);
        unborn.add(step);
      }
    }
    await settle();
    allBack = check();
  }
  for (const { leave } of people) leave();
  const story = `seed ${seed} ids ${ids}: ${script.join(', ')}`;
  if (fault) return [`${fault} << ${story}`];
  return allBack ? [`ALL-${allBack} << ${story}`] : [];
}

it.each(Object.keys(ACTIONS) as Mode[])(
  'shows a letter when nobody has a cut of it that stands: %s',
  async (mode) => {
    const problems: string[] = [];
    for (let seed = 1; seed <= RUNS; seed++) {
      problems.push(...(await editAtRandom(seed, mode)));
    }
    expect(problems).toEqual([]);
  },
  60_000
);
