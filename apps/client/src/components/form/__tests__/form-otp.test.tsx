// @vitest-environment jsdom
import { Button } from '@conduit/ui/components/button';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { FormInputOTP } from '@/components/form/form-otp';

const Schema = z.object({ otp: z.string().length(6, 'Enter the code') });

function OtpForm({ onValid }: { onValid: () => void }) {
  const { control, handleSubmit } = useForm<z.infer<typeof Schema>>({
    resolver: standardSchemaResolver(Schema),
    defaultValues: { otp: '' },
  });

  return (
    <form onSubmit={handleSubmit(onValid)}>
      <FormInputOTP control={control} name="otp" label="Code" />
      <Button type="submit">Verify</Button>
    </form>
  );
}

beforeAll(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(cleanup);

describe('FormInputOTP', () => {
  it('moves focus to the code input when an empty code is submitted', async () => {
    const onValid = vi.fn();
    const { container } = render(<OtpForm onValid={onValid} />);

    const submit = screen.getByRole('button', { name: 'Verify' });
    submit.focus();
    fireEvent.submit(submit.closest('form')!);

    const input = container.querySelector('input[name="otp"]');
    expect(input).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(onValid).not.toHaveBeenCalled();
  });
});
