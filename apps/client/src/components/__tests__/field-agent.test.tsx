// @vitest-environment jsdom
import { Field, FieldLabel } from '@conduit/ui/components/field';
import { Input } from '@conduit/ui/components/input';
import { Textarea } from '@conduit/ui/components/textarea';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, it } from 'vitest';

import { FormInput } from '@/components/form/form-input';
import { FormTextarea } from '@/components/form/form-textarea';

const agent = createAgent();

afterEach(cleanup);

const named = () =>
  agent
    .snapshot()
    .filter(
      (entry) =>
        !entry.offPage &&
        entry.component !== 'more' &&
        entry.component !== 'closed'
    );

function PlainFields() {
  return (
    <>
      <Field>
        <FieldLabel>Channel topic</FieldLabel>
        <Input />
      </Field>
      <Field>
        <FieldLabel>Channel description</FieldLabel>
        <Textarea />
      </Field>
    </>
  );
}

type Values = { title: string; notes: string };
let latest: Values | undefined;

function HookForm() {
  const { control, watch } = useForm<Values>({
    defaultValues: { title: '', notes: '' },
  });
  latest = watch();
  return (
    <form>
      <FormInput control={control} name="title" label="Snippet title" />
      <FormTextarea control={control} name="notes" label="Snippet notes" />
    </form>
  );
}

describe('text fields seen by the agent bridge', () => {
  it('names a Field input and textarea and fills them', async () => {
    render(<PlainFields />);

    const components = named();
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`
      ).toBeTruthy();
    }
    const labels = components.map((entry) => entry.label);
    expect(labels).toContain('Channel topic');
    expect(labels).toContain('Channel description');

    const result = await agent.act({
      steps: [
        { ref: 'Channel topic', action: 'setValue', args: ['Launch plan'] },
        {
          ref: 'Channel description',
          action: 'setValue',
          args: ['Line one\nLine two'],
        },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Channel topic').value).toBe(
      'Launch plan'
    );
    expect(
      screen.getByLabelText<HTMLTextAreaElement>('Channel description').value
    ).toBe('Line one\nLine two');
  });

  it('fills react-hook-form fields through the bridge', async () => {
    render(<HookForm />);

    const labels = named().map((entry) => entry.label);
    expect(labels).toContain('Snippet title');
    expect(labels).toContain('Snippet notes');

    const title = screen.getByLabelText<HTMLInputElement>('Snippet title');
    const notes = screen.getByLabelText<HTMLTextAreaElement>('Snippet notes');
    expect(title.tagName).toBe('INPUT');
    expect(notes.tagName).toBe('TEXTAREA');

    const result = await agent.act({
      steps: [
        { ref: 'Snippet title', action: 'setValue', args: ['Release notes'] },
        { ref: 'Snippet notes', action: 'setValue', args: ['Ship on Friday'] },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(title.value).toBe('Release notes');
    expect(notes.value).toBe('Ship on Friday');
    await waitFor(() =>
      expect(latest).toEqual({
        title: 'Release notes',
        notes: 'Ship on Friday',
      })
    );
  });
});
