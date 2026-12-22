import { format, isSameDay, isSameYear, subDays } from 'date-fns';

/** The day a room began, worded to end a sentence: "today", "yesterday", or "on December 14". */
export function startedOn(date: Date, now: Date) {
  if (isSameDay(date, now)) return 'today';
  if (isSameDay(date, subDays(now, 1))) return 'yesterday';
  return `on ${format(date, isSameYear(date, now) ? 'MMMM d' : 'MMMM d, yyyy')}`;
}
