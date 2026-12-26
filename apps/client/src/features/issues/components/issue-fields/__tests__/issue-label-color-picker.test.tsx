// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';

import { IssueLabelColorPicker } from '../issue-label-color-picker';

const agent = createAgent();

afterEach(cleanup);

function Harness() {
  const [color, setColor] = useState('#ef4444');
  return (
    <>
      <IssueLabelColorPicker value={color} onValueChange={setColor} />
      <output>{color}</output>
    </>
  );
}

it('lets an agent find the picker by name and set its color', async () => {
  render(<Harness />);

  const picker = agent
    .snapshot()
    .find((entry) => entry.component === 'color-picker');
  expect(picker).toMatchObject({ label: 'New label color' });

  const result = await agent.act({
    steps: [{ ref: 'New label color', action: 'setValue', args: ['#3b82f6'] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(screen.getByRole('status').textContent).toBe('#3b82f6');
});

it('lets assistive tools find the picker by name and choose a color', () => {
  render(<Harness />);

  const picker = within(screen.getByRole('group', { name: 'New label color' }));
  fireEvent.click(picker.getByRole('option', { name: 'Blue' }));

  expect(screen.getByRole('status').textContent).toBe('#3b82f6');
  expect(
    picker.getByRole('option', { name: 'Blue', selected: true })
  ).toBeTruthy();
});
