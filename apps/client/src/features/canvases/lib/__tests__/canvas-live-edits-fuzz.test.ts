// @vitest-environment jsdom
import { expect, it } from 'vitest';

import { clientIds, settle, twoPeople } from './canvas-editors';

const RUNS = 50;
const EDITS = 6;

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

/** Two people make random edits at one spot. Returns what went wrong, with the edits that led to it. */
async function editAtRandom(seed: number) {
  const random = seededRandom(seed);
  const at: [number, number] = [random(2), random(6)];
  const { server, an, binh, meet } = await twoPeople(
    ['abcde', 'fghij'],
    at,
    clientIds[seed % 2]
  );
  const people = { an, binh };
  const typed = [...'ABCDEF'];
  const expected = new Set('abcdefghij');
  const script = [`caret ${at}`];

  for (let i = 0; i < EDITS; i++) {
    const name = random(2) === 0 ? 'an' : 'binh';
    const person = people[name];
    const action = (['type', 'enter', 'backspace', 'receive'] as const)[
      random(4)
    ]!;
    script.push(`${name} ${action}`);
    if (action === 'type') {
      const letter = typed.shift()!;
      expected.add(letter);
      await person.type(letter);
    } else if (action === 'receive') {
      server.deliver(name);
      await settle();
    } else {
      const before = person.rows().join('');
      await person[action]();
      const after = person.rows().join('');
      for (const letter of before) {
        if (!after.includes(letter)) expected.delete(letter);
      }
    }
  }

  const story = `seed ${seed}: ${script.join(', ')}`;
  try {
    const letters = [...(await meet()).join('')].sort().join('');
    const wanted = [...expected].sort().join('');
    return letters === wanted ? [] : [`${story}: ${letters}, not ${wanted}`];
  } catch (error) {
    return [`${story}: ${error}`];
  }
}

it('shows both people every letter once after random crossing edits', async () => {
  const problems: string[] = [];
  for (let seed = 1; seed <= RUNS; seed++) {
    problems.push(...(await editAtRandom(seed)));
  }
  expect(problems).toEqual([]);
}, 30_000);
