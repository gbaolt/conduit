import type { Room, RoomMember } from '@conduit/contract';

import { startedOn } from '@/features/rooms/lib/started-on';

export type ChannelSeat =
  | { kind: 'member'; member: RoomMember }
  | { kind: 'more'; count: number }
  | { kind: 'empty' };

const SEATS = 9;

/** The nine squares of the `#`: members first, then empty seats. The last one counts whoever does not fit. */
export function channelSeats(members: RoomMember[]): ChannelSeat[] {
  const overflows = members.length > SEATS;
  const shown = members.slice(0, overflows ? SEATS - 1 : SEATS);
  const seats: ChannelSeat[] = shown.map((member) => ({
    kind: 'member',
    member,
  }));

  if (overflows) {
    seats.push({ kind: 'more', count: members.length - shown.length });
  }
  while (seats.length < SEATS) seats.push({ kind: 'empty' });
  return seats;
}

/**
 * Who started the room, when, and who is in it. `starter` is null when that person has left or is not known.
 * It says "started", not "opened this channel", because a channel converted from a DM keeps the DM's start.
 */
export function channelOrigin(
  channel: Pick<
    Room,
    'visibility' | 'isDefault' | 'memberCount' | 'createdAt' | 'description'
  >,
  {
    starter,
    canAddPeople,
    now,
  }: { starter: string | null; canAddPeople: boolean; now: Date }
) {
  const { memberCount: count } = channel;
  const people = count === 1 ? '1 person' : `${count} people`;

  if (channel.isDefault) {
    return `Everyone in the workspace is here. ${people} so far.`;
  }

  const day = startedOn(channel.createdAt, now);
  const isPrivate = channel.visibility === 'private';
  const started = `${isPrivate ? 'Private. ' : ''}Started ${starter ? `by ${starter} ` : ''}${day}.`;

  if (count === 1 && canAddPeople) {
    const next = channel.description
      ? 'Add people to get it going.'
      : 'Add people and say what it is for.';
    return `${started} ${next}`;
  }
  if (isPrivate) {
    const viewers = count === 1 ? 'you' : `its ${people}`;
    return `${started} Only ${viewers} can see it.`;
  }
  return `${started} ${people} ${count === 1 ? 'has' : 'have'} joined.`;
}
