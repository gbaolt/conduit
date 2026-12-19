'use client';

import { Button } from '@conduit/ui/components/button';
import { Spinner } from '@conduit/ui/components/spinner';
import { IconChevronRight, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';

import { WorkspaceIcon } from '@/components/workspace-icon';
import { cn } from '@/lib/utils';
import {
  useAcceptInvitation,
  useJoinOrganization,
  useOpenWorkspace,
} from '@/services/workspaces/hooks';
import {
  invitationsQuery,
  joinableWorkspacesQuery,
  workspacesQuery,
} from '@/services/workspaces/queries';

import { enterWorkspace } from '../lib/enter-workspace';

const rowClass =
  'flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left outline-none';
const buttonRowClass = cn(
  rowClass,
  'hover:bg-muted focus-visible:bg-muted focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-inset rounded-none active:not-aria-[haspopup]:scale-none disabled:pointer-events-none'
);

function RowText({ title, detail }: { title: ReactNode; detail: ReactNode }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium">{title}</span>
      <span className="text-muted-foreground block truncate text-[13px]">
        {detail}
      </span>
    </span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="py-1.5">
      <h2 className="text-muted-foreground px-4 pt-2 pb-1 text-[13px] font-medium">
        {title}
      </h2>
      <ul>{children}</ul>
    </section>
  );
}

function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-destructive px-4 pb-3 text-sm">
      {children}
    </p>
  );
}

export function WorkspacePicker({ onCreate }: { onCreate: () => void }) {
  const router = useRouter();
  const workspaces = useQuery(workspacesQuery);
  const invitations = useQuery(invitationsQuery);
  const joinable = useQuery(joinableWorkspacesQuery);
  const accept = useAcceptInvitation();
  const join = useJoinOrganization();
  const open = useOpenWorkspace();
  const leaving =
    accept.isPending ||
    accept.isSuccess ||
    join.isPending ||
    join.isSuccess ||
    open.isPending ||
    open.isSuccess;

  return (
    <div className="flex flex-col gap-4">
      <div className="divide-border border-border divide-y rounded-xl border">
        {!!invitations.data?.length && (
          <Section title="Invitations">
            {invitations.data.map((invitation) => (
              <li key={invitation.id} className={rowClass}>
                <WorkspaceIcon
                  id={invitation.organizationId}
                  name={invitation.organizationName}
                  size={36}
                  className="size-9"
                />
                <RowText
                  title={invitation.organizationName}
                  detail={`Invited as ${invitation.role}, expires ${formatDistanceToNow(invitation.expiresAt, { addSuffix: true })}`}
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={leaving}
                  onClick={() =>
                    accept.mutate(
                      { invitationId: invitation.id },
                      { onSuccess: enterWorkspace }
                    )
                  }
                >
                  {accept.isPending &&
                    accept.variables.invitationId === invitation.id && (
                      <Spinner />
                    )}
                  Accept
                </Button>
              </li>
            ))}
            {accept.isError && <ErrorLine>{accept.error.message}</ErrorLine>}
          </Section>
        )}

        {!!joinable.data?.length && (
          <Section title="Join your team">
            {joinable.data.map((workspace) => (
              <li key={workspace.id} className={rowClass}>
                <WorkspaceIcon
                  id={workspace.id}
                  name={workspace.name}
                  logo={workspace.logo}
                  size={36}
                  className="size-9"
                />
                <RowText
                  title={workspace.name}
                  detail="Open to people with your email domain"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={leaving}
                  onClick={() =>
                    join.mutate(
                      { organizationId: workspace.id },
                      { onSuccess: enterWorkspace }
                    )
                  }
                >
                  {join.isPending &&
                    join.variables.organizationId === workspace.id && (
                      <Spinner />
                    )}
                  Join
                </Button>
              </li>
            ))}
            {join.isError && <ErrorLine>{join.error.message}</ErrorLine>}
          </Section>
        )}

        {!!workspaces.data?.length && (
          <Section title="Your workspaces">
            {workspaces.data.map((workspace) => (
              <li key={workspace.id}>
                <Button
                  variant="ghost"
                  type="button"
                  disabled={leaving}
                  onClick={() =>
                    open.mutate(workspace.id, {
                      onSuccess: () => router.push('/'),
                    })
                  }
                  className={buttonRowClass}
                >
                  <WorkspaceIcon
                    id={workspace.id}
                    name={workspace.name}
                    logo={workspace.logo}
                    size={36}
                    className="size-9"
                  />
                  <RowText title={workspace.name} detail={workspace.slug} />
                  {open.isPending && open.variables === workspace.id ? (
                    <Spinner />
                  ) : (
                    <IconChevronRight className="text-muted-foreground size-4" />
                  )}
                </Button>
              </li>
            ))}
            {open.isError && <ErrorLine>{open.error.message}</ErrorLine>}
          </Section>
        )}

        <div className="py-1.5">
          <Button
            variant="ghost"
            type="button"
            disabled={leaving}
            onClick={onCreate}
            className={buttonRowClass}
          >
            <span className="border-border text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-lg border border-dashed">
              <IconPlus className="size-4" />
            </span>
            <RowText
              title="Create a workspace"
              detail="Start a new one and invite your team."
            />
            <IconChevronRight className="text-muted-foreground size-4" />
          </Button>
        </div>
      </div>

      {invitations.isError && (
        <p className="text-muted-foreground text-sm">
          Couldn&apos;t load your invitations.{' '}
          <Button
            size="sm"
            variant="link"
            type="button"
            onClick={() => void invitations.refetch()}
          >
            Try again
          </Button>
        </p>
      )}
      {invitations.data?.length === 0 && (
        <p className="text-muted-foreground text-[13px] text-pretty">
          Waiting for an invitation? Ask a workspace admin to send one to this
          email.
        </p>
      )}
    </div>
  );
}
