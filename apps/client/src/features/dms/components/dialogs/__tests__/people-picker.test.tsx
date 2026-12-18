// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { PeoplePicker, type Person } from '../people-picker';

const people: Person[] = [
  { userId: 'u1', name: 'Ada Lovelace' },
  { userId: 'u2', name: 'Alan Turing' },
  { userId: 'u3', name: 'Grace Hopper' },
];

function Picker() {
  const [selected, setSelected] = useState<Person[]>([]);
  return (
    <PeoplePicker
      people={people}
      selected={selected}
      onChange={setSelected}
      emptyText="Nobody by that name."
    />
  );
}

const search = () => screen.getByRole('combobox', { name: 'Search people' });
const type = (text: string) =>
  fireEvent.change(search(), { target: { value: text } });
const optionNames = () =>
  screen.queryAllByRole('option').map((option) => option.textContent);

afterEach(cleanup);

describe('PeoplePicker', () => {
  it('lists only the people that match the query', async () => {
    render(<Picker />);
    type('ac');

    await waitFor(() =>
      expect(optionNames()).toEqual(['Ada Lovelace', 'Grace Hopper'])
    );
    expect(
      screen.queryByText('Nobody by that name.')?.hasAttribute('data-empty') ??
        false
    ).toBe(false);
  });

  it('shows the empty message when nobody matches', async () => {
    render(<Picker />);
    type('no-such-person-xyz987');

    await waitFor(() => expect(optionNames()).toEqual([]));
    const empty = screen.getByText('Nobody by that name.');
    expect(empty.hasAttribute('data-empty')).toBe(true);
    // `hidden` keeps the message out until the SDK marks the list empty on the message itself.
    expect(empty.className).toMatch(/(^|\s)data-empty:flex(\s|$)/);
  });

  it('renders a chip for each selected person', async () => {
    render(<Picker />);
    type('grace');
    await waitFor(() => expect(optionNames()).toEqual(['Grace Hopper']));

    fireEvent.click(screen.getByRole('option', { name: 'Grace Hopper' }));

    await screen.findByRole('button', { name: 'Remove' });
    screen.getByText('Grace Hopper', {
      selector: '[data-slot="combobox-chip"]',
    });
  });
});
