// @vitest-environment jsdom
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
} from '@conduit/ui/components/alert-dialog';
import { Button } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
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

import { IssueFilingProvider, useIssueFiling } from '../issue-filing-provider';

vi.mock('../../components/dialogs/use-issue-composer', () => ({
  useIssueComposer: () => ({
    fields: {
      title: 'Thread message',
      description: 'Details',
      status: 'TODO',
      priority: 'NONE',
      assigneeId: null,
      labelIds: [],
      dueDate: null,
    },
    destination: null,
    channelMissing: false,
    titleMissing: false,
    pending: false,
    error: null,
    preview: null,
    change: vi.fn(),
    changeDestination: vi.fn(),
    submit: vi.fn(),
    back: vi.fn(),
    confirm: vi.fn(),
  }),
}));
vi.mock('../../components/dialogs/issue-destination-select', () => ({
  IssueDestinationSelect: () => <div data-testid="destination" />,
}));
vi.mock('../../components/dialogs/issue-composer-fields', () => ({
  IssueComposerFields: () => <div data-testid="fields" />,
}));

beforeAll(() => {
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
});
afterEach(cleanup);

function ThreadWithMenu({ onClose }: { onClose: () => void }) {
  const filing = useIssueFiling();
  const [confirming, setConfirming] = useState(false);

  return (
    <section
      aria-label="Thread"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) onClose();
      }}
    >
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" aria-label="More actions" />}
        >
          More
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            onClick={() =>
              filing?.open({
                messageId: 'm1',
                roomId: 'r1',
                roomKind: 'channel',
                roomName: 'general',
                initialTitle: 'Thread message',
                initialDescription: 'Details',
              })
            }
          >
            Create issue
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setConfirming(true)}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete this message?</AlertDialogTitle>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 40)));

it('closes only the New issue dialog on Escape and keeps the thread panel open', async () => {
  const onClose = vi.fn();
  render(
    <IssueFilingProvider>
      <ThreadWithMenu onClose={onClose} />
    </IssueFilingProvider>
  );

  const trigger = screen.getByRole('button', { name: 'More actions' });
  trigger.focus();
  fireEvent.click(trigger);
  const item = await screen.findByRole('menuitem', { name: 'Create issue' });
  fireEvent.click(item);

  const dialog = await screen.findByRole('dialog', { name: 'New issue' });
  await settle();

  const target = document.activeElement ?? dialog;
  fireEvent.keyDown(target, { key: 'Escape' });
  await settle();

  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'New issue' })).toBeNull()
  );
  expect(onClose).not.toHaveBeenCalled();

  // A second Escape closes the thread panel once focus is back inside it.
  fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), {
    key: 'Escape',
  });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('closes only the Delete alert dialog on Escape and keeps the thread panel open', async () => {
  const onClose = vi.fn();
  render(
    <IssueFilingProvider>
      <ThreadWithMenu onClose={onClose} />
    </IssueFilingProvider>
  );

  const trigger = screen.getByRole('button', { name: 'More actions' });
  trigger.focus();
  fireEvent.click(trigger);
  const item = await screen.findByRole('menuitem', { name: 'Delete' });
  fireEvent.click(item);

  const dialog = await screen.findByRole('alertdialog', {
    name: 'Delete this message?',
  });
  await settle();

  const target = document.activeElement ?? dialog;
  fireEvent.keyDown(target, { key: 'Escape' });
  await settle();

  await waitFor(() =>
    expect(
      screen.queryByRole('alertdialog', { name: 'Delete this message?' })
    ).toBeNull()
  );
  expect(onClose).not.toHaveBeenCalled();
});
