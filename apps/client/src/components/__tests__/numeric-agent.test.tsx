// @vitest-environment jsdom
import { TimeInput } from '@conduit/ui/components/time-input';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { useForm } from 'react-hook-form';
import { afterEach, expect, it, vi } from 'vitest';

import { FormNumberInput } from '../form/form-input';

afterEach(cleanup);

function Quantity() {
  const { control, watch } = useForm({ defaultValues: { quantity: 2 } });
  return (
    <>
      <FormNumberInput
        control={control}
        name="quantity"
        min={1}
        max={4}
        label="Quantity"
      />
      <output>{watch('quantity')}</output>
    </>
  );
}

it('steps a form quantity through the bridge', async () => {
  const agent = createAgent();
  render(<Quantity />);
  const result = await agent.act({
    steps: [{ ref: 'Quantity', action: 'increment' }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await waitFor(() => expect(screen.getByText('3')).toBeTruthy());
});
it('edits time', async () => {
  const change = vi.fn();
  const agent = createAgent();
  render(
    <TimeInput aria-label="Start" defaultValue="09:30" onValueChange={change} />
  );
  const result = await agent.act({
    steps: [{ ref: 'Start', action: 'setValue', args: ['14:20'] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(change.mock.calls[0]?.[0]).toBe('14:20');
});
