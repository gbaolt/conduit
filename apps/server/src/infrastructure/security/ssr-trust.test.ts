import { describe, expect, it } from 'vitest';

import { isTrustedSsrRequest } from './ssr-trust';

const secret = 'test-only-ssr-secret-0123456789abcdef';

describe('SSR trust', () => {
  it('trusts the Next server only with a verified user and the shared secret', () => {
    expect(
      isTrustedSsrRequest({ token: secret, secret, userId: 'user-1' })
    ).toBe(true);
  });

  it.each([
    undefined,
    '',
    'wrong',
    'x'.repeat(secret.length),
    [secret],
    `${secret}, ${secret}`,
  ])('rejects a missing, forged, or duplicate header (%j)', (token) => {
    expect(isTrustedSsrRequest({ token, secret, userId: 'user-1' })).toBe(
      false
    );
  });

  it.each([undefined, '', 'too-short'])(
    'fails closed with invalid configuration (%j)',
    (configured) => {
      expect(
        isTrustedSsrRequest({
          token: configured,
          secret: configured,
          userId: 'user-1',
        })
      ).toBe(false);
    }
  );

  it('does not exempt a request without a verified session, even with the secret', () => {
    expect(
      isTrustedSsrRequest({ token: secret, secret, userId: undefined })
    ).toBe(false);
  });

  it('compares bytes safely when equal character counts have different byte lengths', () => {
    expect(
      isTrustedSsrRequest({
        token: 'é'.repeat(secret.length),
        secret,
        userId: 'user-1',
      })
    ).toBe(false);
  });
});
