// @vitest-environment jsdom
import { FileInput, FileInputTrigger } from '@conduit/ui/components/file-input';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { useForm } from 'react-hook-form';
import { afterEach, expect, it, vi } from 'vitest';

import { FormPasswordInput } from '../form/form-password-input';

afterEach(cleanup);

function Credentials() {
  const { control, watch } = useForm({ defaultValues: { password: '' } });
  return (
    <>
      <FormPasswordInput
        control={control}
        name="password"
        label="Password"
        autoComplete="current-password"
      />
      <output>{watch('password').length}</output>
    </>
  );
}

it('updates form state without publishing the password', () => {
  const agent = createAgent();
  render(<Credentials />);
  const input = screen.getByLabelText('Password');
  fireEvent.input(input, { target: { value: 'secret123' } });
  expect(screen.getByText('9')).toBeTruthy();
  expect(input.getAttribute('type')).toBe('password');
  expect(input.getAttribute('autocomplete')).toBe('current-password');
  expect(JSON.stringify(agent.snapshot())).not.toContain('secret123');
});

it('passes accepted files to the upload handler and rejects invalid files', () => {
  const receive = vi.fn();
  const reject = vi.fn();
  const view = render(
    <FileInput
      aria-label="Icon"
      accept="image/png"
      value={[]}
      onValueChange={receive}
      onReject={reject}
    >
      <FileInputTrigger>Upload</FileInputTrigger>
    </FileInput>
  );
  const input = view.container.querySelector('input[type=file]')!;
  const icon = new File(['x'], 'logo.png', { type: 'image/png' });
  fireEvent.change(input, { target: { files: [icon] } });
  expect(receive.mock.calls[0]?.[0]).toEqual([icon]);
  fireEvent.change(input, {
    target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] },
  });
  expect(reject).toHaveBeenCalledTimes(1);
  expect(receive).toHaveBeenCalledTimes(1);
});
