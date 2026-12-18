// @vitest-environment jsdom
import { Toolbar, ToolbarButton } from '@conduit/ui/components/toolbar';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(cleanup);

it('moves focus between toolbar actions and exposes each by name', async () => {
  const save = vi.fn();
  const agent = createAgent();
  render(
    <Toolbar aria-label="Editing">
      <ToolbarButton>Undo</ToolbarButton>
      <ToolbarButton onClick={save}>Save</ToolbarButton>
    </Toolbar>
  );
  const undo = screen.getByRole('button', { name: 'Undo' });
  undo.focus();
  fireEvent.keyDown(undo, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Save' })
  );
  const result = await agent.act({ steps: [{ ref: 'Save', action: 'click' }] });
  expect(result.ok, result.error?.message).toBe(true);
  expect(save).toHaveBeenCalledTimes(1);
});
