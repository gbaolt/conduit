// @vitest-environment jsdom
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
} from '@conduit/ui/components/alert-dialog';
import { Button } from '@conduit/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@conduit/ui/components/dialog';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

import { ThreadPanel } from '../thread-panel';

vi.mock('@/services/messages/queries', () => ({
  threadRootQuery: (threadId: string) => ({
    queryKey: ['thread-root', threadId],
    queryFn: async () => ({ id: threadId, roomId: 'room-1', parentId: null }),
  }),
}));
vi.mock('@/services/workspaces/hooks', () => ({
  useAiSettings: () => ({ data: { aiEnabled: false } }),
}));
vi.mock('@/features/messages/hooks/use-room-name', () => ({
  useRoomName: () => ({ title: '#launch' }),
}));
vi.mock('@/features/messages/context/summary', () => ({
  SummaryProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/features/messages/components/summary/summary-menu', () => ({
  SummaryThreadItem: () => null,
}));
vi.mock('@/features/messages/components/conversation/conversation', () => ({
  Conversation: () => (
    <div role="textbox" aria-label="Reply" tabIndex={0}>
      Reply composer
    </div>
  ),
}));

beforeAll(() => {
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
});
afterEach(cleanup);

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 40)));

function Harness({
  kind,
  onClose,
}: {
  kind: 'dialog' | 'alertdialog';
  onClose: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
  );

  return (
    <QueryClientProvider client={client}>
      <Button type="button" onClick={() => setOpen(true)}>
        Open overlay
      </Button>
      <ThreadPanel roomId="room-1" threadId="root-1" onClose={onClose} />
      {kind === 'dialog' ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogTitle>New issue</DialogTitle>
          </DialogContent>
        </Dialog>
      ) : (
        <AlertDialog open={open} onOpenChange={setOpen}>
          <AlertDialogContent>
            <AlertDialogTitle>Delete this message?</AlertDialogTitle>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </QueryClientProvider>
  );
}

it.each(['dialog', 'alertdialog'] as const)(
  'keeps the thread open when Escape closes a %s while focus is inside the thread, then closes on a second Escape',
  async (kind) => {
    const onClose = vi.fn();
    render(<Harness kind={kind} onClose={onClose} />);

    const composer = await screen.findByRole('textbox', { name: 'Reply' });
    fireEvent.click(screen.getByRole('button', { name: 'Open overlay' }));
    expect(await screen.findByRole(kind)).toBeTruthy();
    await settle();

    // Focus inside the thread panel (as after a layout switch remounts the thread composer).
    composer.focus();
    fireEvent.keyDown(composer, { key: 'Escape' });
    await settle();

    await waitFor(() => expect(screen.queryByRole(kind)).toBeNull());
    expect(onClose).not.toHaveBeenCalled();

    // A second Escape closes the thread panel itself.
    fireEvent.keyDown(composer, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  }
);
