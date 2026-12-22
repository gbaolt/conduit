import type { RoomMember } from '@conduit/contract';
import { describe, expect, test } from 'vitest';

import { channelOrigin, channelSeats } from '../channel-intro';

const people = (count: number): RoomMember[] =>
  Array.from({ length: count }, (_, index) => ({
    userId: `u${index}`,
    name: `Person ${index}`,
    email: `p${index}@example.com`,
    image: null,
    role: 'member',
    joinedAt: new Date(2026, 11, 1),
  }));

const kinds = (count: number) =>
  channelSeats(people(count)).map((seat) => seat.kind);

describe('channelSeats', () => {
  test('fills the seats nobody has taken', () => {
    expect(kinds(2)).toEqual([
      ...Array(2).fill('member'),
      ...Array(7).fill('empty'),
    ]);
  });

  test('gives all nine seats to nine people', () => {
    expect(kinds(9)).toEqual(Array(9).fill('member'));
  });

  test('counts everyone past the eighth in the last seat', () => {
    expect(kinds(10)).toEqual([...Array(8).fill('member'), 'more']);
    expect(channelSeats(people(48)).at(-1)).toEqual({
      kind: 'more',
      count: 40,
    });
  });
});

describe('channelOrigin', () => {
  const channel = {
    visibility: 'public' as const,
    isDefault: false,
    memberCount: 7,
    createdAt: new Date(2026, 11, 14),
    description: null,
  };
  const context = {
    starter: 'Leo Park',
    canAddPeople: true,
    now: new Date(2026, 11, 22),
  };
  const solo = { ...channel, memberCount: 1, createdAt: context.now };
  const byYou = { ...context, starter: 'you' };

  test('names who started a public channel and how many joined', () => {
    expect(channelOrigin(channel, context)).toBe(
      'Started by Leo Park on December 14. 7 people have joined.'
    );
  });

  test('says who can see a private channel', () => {
    expect(
      channelOrigin(
        { ...channel, visibility: 'private', memberCount: 4 },
        context
      )
    ).toBe(
      'Private. Started by Leo Park on December 14. Only its 4 people can see it.'
    );
  });

  test.each([
    [
      'a new public channel',
      solo,
      'Started by you today. Add people and say what it is for.',
    ],
    [
      'a new private channel',
      { ...solo, visibility: 'private' as const },
      'Private. Started by you today. Add people and say what it is for.',
    ],
    [
      'a channel that already says what it is for',
      { ...solo, description: 'Launch plans' },
      'Started by you today. Add people to get it going.',
    ],
  ])('asks the only member to add people to %s', (_, room, expected) => {
    expect(channelOrigin(room, byYou)).toBe(expected);
  });

  test.each([
    ['public' as const, 'Started by you today. 1 person has joined.'],
    ['private' as const, 'Private. Started by you today. Only you can see it.'],
  ])(
    'does not ask for people in a %s channel when the viewer may not add them',
    (visibility, expected) => {
      expect(
        channelOrigin(
          { ...solo, visibility },
          { ...byYou, canAddPeople: false }
        )
      ).toBe(expected);
    }
  );

  test('leaves the name out when nobody is known to have started it', () => {
    expect(channelOrigin(channel, { ...context, starter: null })).toBe(
      'Started on December 14. 7 people have joined.'
    );
  });

  test('describes the default channel by who is in it', () => {
    expect(
      channelOrigin({ ...channel, isDefault: true, memberCount: 48 }, context)
    ).toBe('Everyone in the workspace is here. 48 people so far.');
  });
});
