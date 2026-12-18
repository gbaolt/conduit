// @vitest-environment jsdom
import {
  Sortable,
  SortableContent,
  SortableItem,
} from '@conduit/ui/components/sortable';
import { cleanup, render } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(cleanup);

it('moves a tab by stable key and rejects unknown or pinned keys', async () => {
  const agent = createAgent();
  const save = vi.fn();
  const tabs = [
    { id: 'a', name: 'Alpha' },
    { id: 'b', name: 'Beta' },
  ];
  render(
    <Sortable
      label="Tab order"
      value={tabs}
      getItemValue={(tab) => tab.id}
      getItemLabel={(tab) => tab.name}
      onValueChange={save}
    >
      <SortableContent>
        {tabs.map((tab) => (
          <SortableItem key={tab.id} value={tab.id}>
            {tab.name}
          </SortableItem>
        ))}
      </SortableContent>
    </Sortable>
  );
  const list = agent.snapshot().find((item) => item.label === 'Tab order');
  expect(JSON.stringify(list)).toContain('Alpha');
  const move = (key: string) =>
    agent.act({
      steps: [{ ref: 'Tab order', action: 'move', args: [key, 0] }],
    });
  const result = await move('b');
  expect(result.ok, result.error?.message).toBe(true);
  expect(save).toHaveBeenCalledWith([tabs[1], tabs[0]]);
  expect((await move('pinned')).ok).toBe(false);
  expect(save).toHaveBeenCalledTimes(1);
});
