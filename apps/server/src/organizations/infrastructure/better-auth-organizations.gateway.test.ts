import { AuthService } from '@thallesp/nestjs-better-auth';
import { APIError } from 'better-auth/api';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { auth } from '@/infrastructure/auth/auth.config';

import { BetterAuthOrganizationsGateway } from './better-auth-organizations.gateway';

afterEach(() => vi.restoreAllMocks());

const gateway = new BetterAuthOrganizationsGateway(new AuthService({ auth }));

describe('Better Auth batch error boundary', () => {
  it.each([
    [
      new APIError('BAD_REQUEST', { code: 'INVITATION_NOT_FOUND' }),
      'INVITATION_NOT_FOUND',
    ],
    [
      new APIError('FORBIDDEN', {
        code: 'YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION',
      }),
      'FORBIDDEN',
    ],
    [new APIError('FORBIDDEN', { message: 'Deactivated' }), 'FORBIDDEN'],
  ] as const)('normalizes cancellation error %s', async (failure, code) => {
    vi.spyOn(auth.api, 'cancelInvitation').mockRejectedValueOnce(failure);
    await expect(
      gateway.cancelInvitation(new Headers(), 'invitation')
    ).rejects.toMatchObject({ name: 'DomainError', code });
  });

  it('normalizes a role write denied after the caller was deactivated', async () => {
    vi.spyOn(auth.api, 'updateMemberRole').mockRejectedValueOnce(
      new APIError('FORBIDDEN', { message: 'Deactivated' })
    );
    await expect(
      gateway.updateMemberRole(new Headers(), 'org', 'member', 'admin')
    ).rejects.toMatchObject({ name: 'DomainError', code: 'FORBIDDEN' });
  });

  it('propagates an unexpected upstream failure', async () => {
    const failure = new Error('upstream unavailable');
    vi.spyOn(auth.api, 'cancelInvitation').mockRejectedValueOnce(failure);
    await expect(
      gateway.cancelInvitation(new Headers(), 'invitation')
    ).rejects.toBe(failure);
  });
});
