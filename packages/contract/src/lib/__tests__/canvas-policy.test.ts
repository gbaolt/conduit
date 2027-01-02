import { describe, expect, it } from 'vitest';

import type { WorkspaceRole } from '@/schemas/organizations';

import {
  type CanvasAction,
  type CanvasViewer,
  canCanvas,
  canCreateCanvas,
  checkCanvas,
  type PolicyCanvas,
} from '../canvas-policy';
import { canChannel, type PolicyChannel } from '../channel-policy';

const joined = {
  starredAt: null,
  sectionId: null,
  notify: null,
  mutedAt: null,
  closedAt: null,
};

const channel = (overrides: Partial<PolicyChannel> = {}): PolicyChannel => ({
  kind: 'channel',
  visibility: 'public',
  permissions: {
    post: 'everyone',
    reply: 'everyone',
    mentionEveryone: 'everyone',
    tabs: 'everyone',
  },
  isDefault: false,
  archivedAt: null,
  membership: { role: 'member', ...joined },
  ...overrides,
});

const inChannel = (overrides: Partial<PolicyChannel> = {}): PolicyCanvas => ({
  createdById: 'author',
  channel: channel(overrides),
  membership: null,
});

const standalone = (role: 'editor' | 'viewer' | null): PolicyCanvas => ({
  createdById: 'author',
  channel: null,
  membership: role && { role },
});

const viewer = (
  workspaceRole: WorkspaceRole = 'member',
  userId = 'someone'
): CanvasViewer => ({ userId, workspaceRole });

const actions: CanvasAction[] = [
  'view',
  'edit',
  'comment',
  'manageSharing',
  'delete',
];

const results = (canvasViewer: CanvasViewer, canvas: PolicyCanvas) =>
  Object.fromEntries(
    actions.map((action) => [action, checkCanvas(action, canvasViewer, canvas)])
  );

describe('canvasPolicy', () => {
  it('lets a public channel member read and edit, but not share or delete what they did not write', () => {
    expect(results(viewer(), inChannel())).toEqual({
      view: null,
      edit: null,
      comment: null,
      manageSharing: 'FORBIDDEN',
      delete: 'FORBIDDEN',
    });
  });

  it('lets the author and a workspace admin delete a channel canvas', () => {
    expect(checkCanvas('delete', viewer('member', 'author'), inChannel())).toBe(
      null
    );
    expect(checkCanvas('delete', viewer('admin'), inChannel())).toBe(null);
  });

  it('lets someone outside a public channel read it but not edit it', () => {
    expect(results(viewer(), inChannel({ membership: null }))).toMatchObject({
      view: null,
      edit: 'FORBIDDEN',
    });
  });

  it('hides a private channel canvas from everyone outside the channel, admins included', () => {
    const canvas = inChannel({ visibility: 'private', membership: null });
    expect(checkCanvas('view', viewer(), canvas)).toBe('NOT_FOUND');
    expect(checkCanvas('edit', viewer('owner'), canvas)).toBe('NOT_FOUND');
  });

  it('leaves an archived channel canvas read-only', () => {
    expect(
      results(viewer('admin'), inChannel({ archivedAt: new Date() }))
    ).toEqual({
      view: null,
      edit: 'CHANNEL_ARCHIVED',
      comment: 'CHANNEL_ARCHIVED',
      manageSharing: 'CHANNEL_ARCHIVED',
      delete: 'CHANNEL_ARCHIVED',
    });
  });

  it('lets a standalone editor do everything', () => {
    expect(results(viewer(), standalone('editor'))).toEqual({
      view: null,
      edit: null,
      comment: null,
      manageSharing: null,
      delete: null,
    });
  });

  it('lets a standalone viewer read only', () => {
    expect(results(viewer(), standalone('viewer'))).toEqual({
      view: null,
      edit: 'FORBIDDEN',
      comment: 'FORBIDDEN',
      manageSharing: 'FORBIDDEN',
      delete: 'FORBIDDEN',
    });
  });

  it('hides a standalone canvas from anyone it is not shared with, admins included', () => {
    for (const role of ['member', 'admin', 'owner'] as const) {
      for (const action of actions) {
        expect(checkCanvas(action, viewer(role), standalone(null))).toBe(
          'NOT_FOUND'
        );
      }
    }
  });
});

const everyone = {
  post: 'everyone',
  reply: 'everyone',
  mentionEveryone: 'everyone',
  tabs: 'everyone',
} as const;
const managers = {
  post: 'managers',
  reply: 'managers',
  mentionEveryone: 'managers',
  tabs: 'managers',
} as const;
const as = (role: 'member' | 'manager') => ({ role, ...joined });

type Person = { workspaceRole: WorkspaceRole; channel: PolicyChannel };
type Can = (person: Person) => boolean;

const canvasBy =
  (action: CanvasAction, createdById: string): Can =>
  ({ workspaceRole, channel }) =>
    canCanvas(action, viewer(workspaceRole), {
      createdById,
      channel,
      membership: null,
    });
const inRoom =
  (action: Parameters<typeof canChannel>[0]): Can =>
  ({ workspaceRole, channel }) =>
    canChannel(action, workspaceRole, channel);

describe('who can do what in a channel', () => {
  const people: [string, Person][] = [
    ['member, everyone posts', { workspaceRole: 'member', channel: channel() }],
    [
      'member, managers post',
      {
        workspaceRole: 'member',
        channel: channel({ permissions: { ...everyone, post: 'managers' } }),
      },
    ],
    [
      'manager',
      {
        workspaceRole: 'member',
        channel: channel({
          permissions: managers,
          membership: as('manager'),
        }),
      },
    ],
    [
      'workspace admin in the channel',
      {
        workspaceRole: 'admin',
        channel: channel({ permissions: managers }),
      },
    ],
    [
      'workspace owner in the channel',
      {
        workspaceRole: 'owner',
        channel: channel({ permissions: managers }),
      },
    ],
    [
      'admin outside a public channel',
      { workspaceRole: 'admin', channel: channel({ membership: null }) },
    ],
    [
      'admin outside a private channel',
      {
        workspaceRole: 'admin',
        channel: channel({ visibility: 'private', membership: null }),
      },
    ],
  ];

  // One letter per person above: y allowed, n refused.
  const table: [string, string, Can][] = [
    ['read messages and issues', 'yyyyyyn', inRoom('view')],
    ['read a canvas', 'yyyyyyn', canvasBy('view', 'author')],
    [
      'send a message, create or edit an issue',
      'ynyyynn',
      inRoom('sendMessage'),
    ],
    [
      'create a canvas',
      'ynyyynn',
      (person) => canCreateCanvas(person.workspaceRole, person.channel),
    ],
    [
      'edit a canvas, save or restore a version',
      'ynyyynn',
      canvasBy('edit', 'author'),
    ],
    ['edit their own canvas', 'ynyyynn', canvasBy('edit', 'someone')],
    ['comment on a canvas', 'ynyyynn', canvasBy('comment', 'author')],
    ['delete their own canvas', 'ynyyynn', canvasBy('delete', 'someone')],
    ["delete someone else's canvas", 'nnyyynn', canvasBy('delete', 'author')],
    [
      'react, pin, edit or delete their own message',
      'yyyyynn',
      inRoom('participate'),
    ],
    ['reply', 'yyyyynn', inRoom('reply')],
    ['mention everyone', 'yyyyynn', inRoom('mentionEveryone')],
    ['edit tabs', 'yyyyynn', inRoom('editTabs')],
  ];

  describe.each(table)('%s (%s)', (_what, cells, can) => {
    it.each(people.map(([who, p], i) => [who, p, cells[i] === 'y'] as const))(
      '%s',
      (_who, person, allowed) => {
        expect(can(person)).toBe(allowed);
      }
    );
  });

  it.each([
    ['reply', 'reply'],
    ['mentionEveryone', 'mentionEveryone'],
    ['tabs', 'editTabs'],
  ] as const)(
    'refuses a member by the %s setting alone, and keeps their canvases',
    (setting, action) => {
      const restricted = channel({
        permissions: { ...everyone, [setting]: 'managers' },
      });
      expect(canChannel(action, 'member', restricted)).toBe(false);
      expect(canCreateCanvas('member', restricted)).toBe(true);
    }
  );

  it('refuses a member with FORBIDDEN, and still lets them read', () => {
    expect(
      results(
        viewer('member', 'author'),
        inChannel({ permissions: { ...everyone, post: 'managers' } })
      )
    ).toEqual({
      view: null,
      edit: 'FORBIDDEN',
      comment: 'FORBIDDEN',
      manageSharing: 'FORBIDDEN',
      delete: 'FORBIDDEN',
    });
  });

  it.each(['member', 'admin', 'owner'] as const)(
    'leaves an archived channel read-only for role %s, whoever can post',
    (role) => {
      for (const permissions of [everyone, managers]) {
        const archived = channel({
          archivedAt: new Date(),
          permissions,
          membership: as('manager'),
        });
        const person = { workspaceRole: role, channel: archived };
        expect(canvasBy('view', 'someone')(person)).toBe(true);
        expect(inRoom('view')(person)).toBe(true);
        expect(canCreateCanvas(role, archived)).toBe(false);
        expect(inRoom('sendMessage')(person)).toBe(false);
        for (const action of ['edit', 'comment', 'delete'] as const) {
          expect(canvasBy(action, 'someone')(person)).toBe(false);
        }
      }
    }
  );

  it('lets both people in a DM edit canvases, whatever settings are stored', () => {
    const dm = channel({
      kind: 'dm',
      visibility: 'private',
      permissions: managers,
    });
    const canvas = { createdById: 'author', channel: dm, membership: null };
    for (const userId of ['author', 'someone']) {
      expect(results(viewer('member', userId), canvas)).toMatchObject({
        view: null,
        edit: null,
        comment: null,
      });
    }
    expect(canCreateCanvas('member', dm)).toBe(true);
  });
});
