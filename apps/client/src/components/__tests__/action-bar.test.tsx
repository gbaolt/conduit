// @vitest-environment jsdom
import {
  ActionBar,
  ActionBarGroup,
  ActionBarItem,
} from '@conduit/ui/components/action-bar';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

describe('ActionBar refs', () => {
  it('runs callback ref cleanups for the root, group, and item on unmount', () => {
    const attached: string[] = [];
    const cleaned: string[] = [];
    const track = (name: string) => (node: HTMLElement | null) => {
      if (node) attached.push(name);
      return () => {
        cleaned.push(name);
      };
    };
    const rootRef = vi.fn(track('root'));
    const groupRef = vi.fn(track('group'));
    const itemRef = vi.fn(track('item'));

    const { unmount } = render(
      <ActionBar open ref={rootRef}>
        <ActionBarGroup ref={groupRef}>
          <ActionBarItem ref={itemRef}>Delete</ActionBarItem>
        </ActionBarGroup>
      </ActionBar>
    );

    expect(attached.sort()).toEqual(['group', 'item', 'root']);
    expect(cleaned).toEqual([]);

    unmount();

    expect(cleaned.sort()).toEqual(['group', 'item', 'root']);
    // React 19 calls the cleanup instead of calling the ref with null.
    for (const ref of [rootRef, groupRef, itemRef]) {
      expect(ref).not.toHaveBeenCalledWith(null);
    }
  });
});
