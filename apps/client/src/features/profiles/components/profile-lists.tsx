'use client';

import {
  type ListedFile,
  type Profile,
  PROFILE_ISSUES_MAX,
} from '@conduit/contract';
import { buttonVariants } from '@conduit/ui/components/button';
import { Skeleton } from '@conduit/ui/components/skeleton';
import { IconHash, IconLock } from '@tabler/icons-react';
import type { Route } from 'next';

import { FileKindIcon } from '@/components/file-kind-icon';
import { IssueStatusIcon } from '@/features/issues/components/issue-status-icon';
import {
  dueLabel,
  issueStatusLabels,
} from '@/features/issues/lib/issue-fields';
import { issueHref } from '@/features/issues/lib/issue-href';
import { useRoomName } from '@/features/messages/hooks/use-room-name';
import { messagePath } from '@/features/messages/lib/message-link';
import { formatSharedOn } from '@/lib/format';

import { peopleLabel } from '../lib/profile-labels';
import { ProfileLink } from './profile-link';
import { ProfileSection, ProfileSectionRow } from './profile-section';

const GLYPHS = { public: IconHash, private: IconLock } as const;

function ProfileListsChannels({
  channels,
  title,
}: {
  channels: Profile['channels'];
  title: string;
}) {
  return (
    <ProfileSection title={title} count={channels.length} limit={5}>
      {channels.map((channel) => {
        const Glyph = GLYPHS[channel.visibility];
        return (
          <ProfileSectionRow
            key={channel.id}
            href={`/channels/${channel.id}` as Route}
            meta={peopleLabel(channel.memberCount)}
          >
            <Glyph className="text-muted-foreground size-4 shrink-0" />
            <span className="truncate">{channel.name}</span>
          </ProfileSectionRow>
        );
      })}
    </ProfileSection>
  );
}

function ProfileListsIssues({
  issues,
  title,
}: {
  issues: Profile['issues'];
  title: string;
}) {
  return (
    <ProfileSection
      title={title}
      count={issues.total}
      limit={3}
      footer={
        issues.total > issues.items.length && (
          <p className="text-muted-foreground py-2 text-xs">
            Showing the first {PROFILE_ISSUES_MAX}.
          </p>
        )
      }
    >
      {issues.items.map((issue) => (
        <ProfileSectionRow
          key={issue.id}
          href={issueHref(issue)}
          meta={issue.dueDate && dueLabel(issue.dueDate)}
        >
          <IssueStatusIcon status={issue.status} />
          <span className="sr-only">{issueStatusLabels[issue.status]}</span>
          <span className="text-muted-foreground shrink-0">{issue.key}</span>
          <span className="truncate">{issue.title}</span>
        </ProfileSectionRow>
      ))}
    </ProfileSection>
  );
}

/** A DM's name is known only from the viewer's DM list. */
function ProfileListsDmName({ roomId }: { roomId: string }) {
  const { title } = useRoomName(roomId);
  return title || <Skeleton className="inline-block h-3 w-16" />;
}

function ProfileListsFileMeta({ file }: { file: ListedFile }) {
  return (
    <>
      <span className="max-sm:hidden">
        {file.room.kind === 'channel' ? (
          `#${file.room.name}`
        ) : (
          <ProfileListsDmName roomId={file.room.id} />
        )}
        {', '}
      </span>
      {formatSharedOn(file.createdAt)}
    </>
  );
}

/** The sections with something in them: channels, open issues and files. */
export function ProfileLists({
  profile: { channels, issues, files },
  userId,
  isSelf,
  deactivated,
}: {
  profile: Profile;
  userId: string;
  isSelf: boolean;
  deactivated: boolean;
}) {
  let issuesTitle = isSelf ? 'Assigned to you' : 'Assigned issues';
  if (deactivated) issuesTitle = 'Still assigned';

  return (
    <>
      {channels.length > 0 && (
        <ProfileListsChannels
          channels={channels}
          title={isSelf ? 'Your channels' : 'Channels you share'}
        />
      )}
      {issues.total > 0 && (
        <ProfileListsIssues issues={issues} title={issuesTitle} />
      )}
      {files.total > 0 && (
        <ProfileSection
          title={isSelf ? 'Files you shared' : 'Files shared'}
          count={files.total}
          action={
            files.total > files.items.length && (
              <ProfileLink
                href={`/files?person=${encodeURIComponent(userId)}` as Route}
                className={buttonVariants({
                  variant: 'link',
                  size: 'xs',
                  className: 'px-0 pointer-coarse:h-11',
                })}
              >
                View all
              </ProfileLink>
            )
          }
        >
          {files.items.map((file) => (
            <ProfileSectionRow
              key={file.id}
              href={messagePath({
                id: file.messageId,
                roomId: file.room.id,
                parentId: file.parentId,
                kind: file.room.kind,
              })}
              meta={<ProfileListsFileMeta file={file} />}
            >
              <FileKindIcon
                contentType={file.contentType}
                className="text-muted-foreground size-4 shrink-0"
              />
              <span className="truncate">{file.name}</span>
            </ProfileSectionRow>
          ))}
        </ProfileSection>
      )}
    </>
  );
}
