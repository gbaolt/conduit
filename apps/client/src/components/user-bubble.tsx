import { cn } from '@conduit/ui/lib/utils';

import { UserAvatar } from '@/components/user-avatar';

/** A bubble's corners are 26% of its size and its initial 42%, so each size sets all three. */
const SIZES = {
  lg: { px: 136, className: 'size-34 rounded-[35px] text-[57px]' },
  md: { px: 96, className: 'size-24 rounded-[25px] text-[40px]' },
  sm: { px: 72, className: 'size-18 rounded-[19px] text-[30px]' },
} as const;

/** The square corner is the bubble's tail: bottom left for them, bottom right for the viewer. */
const TAILS = {
  theirs: 'rounded-bl-[4px]',
  yours: 'rounded-br-[4px]',
} as const;

type Shape = { size: keyof typeof SIZES; side: keyof typeof TAILS };

/** The bubble's classes, for something that sits among bubbles without a photo, such as a count. */
export const userBubbleShape = ({ size, side }: Shape) =>
  cn(SIZES[size].className, TAILS[side]);

/** Someone's photo cut to the shape of a message bubble. */
export function UserBubble({
  person,
  side,
  size,
  className,
}: Shape & {
  person: { name: string; image: string | null };
  className?: string;
}) {
  return (
    <UserAvatar
      name={person.name}
      image={person.image}
      loadSize={SIZES[size].px}
      className={cn(
        'bg-muted ring-background shrink-0 font-semibold ring-[5px]',
        userBubbleShape({ size, side }),
        side === 'yours' && 'bg-primary text-primary-foreground',
        className
      )}
    />
  );
}
