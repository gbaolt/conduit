import { timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

const SecretSchema = z.string().min(32);

export function isTrustedSsrRequest({
  token,
  secret,
  userId,
}: {
  token: string | string[] | undefined;
  secret: string | undefined;
  userId: string | undefined;
}): boolean {
  if (!userId || typeof token !== 'string') return false;
  const configured = SecretSchema.safeParse(secret);
  if (!configured.success) return false;

  const expected = Buffer.from(configured.data);
  const received = Buffer.from(token);
  return (
    expected.length === received.length && timingSafeEqual(expected, received)
  );
}
