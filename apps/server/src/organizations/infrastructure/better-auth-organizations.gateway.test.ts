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

describe('Better Auth batch invitation cancel', () => {
  it('cancels the workspace invitations in one adapter write that sets only the status', async () => {
    const { adapter } = await auth.$context;
    const updateMany = vi.spyOn(adapter, 'updateMany').mockResolvedValue(2);

    await gateway.cancelInvitations('org', ['a', 'b']);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith({
      model: 'invitation',
      where: [
        { field: 'organizationId', value: 'org' },
        { field: 'id', operator: 'in', value: ['a', 'b'] },
      ],
      update: { status: 'canceled' },
    });
  });

  it('normalizes a mapped adapter error and propagates an unexpected one', async () => {
    const { adapter } = await auth.$context;
    const failure = new Error('upstream unavailable');
    vi.spyOn(adapter, 'updateMany')
      .mockRejectedValueOnce(
        new APIError('BAD_REQUEST', { code: 'INVITATION_NOT_FOUND' })
      )
      .mockRejectedValueOnce(failure);

    await expect(gateway.cancelInvitations('org', ['a'])).rejects.toMatchObject(
      { name: 'DomainError', code: 'INVITATION_NOT_FOUND' }
    );
    await expect(gateway.cancelInvitations('org', ['a'])).rejects.toBe(failure);
  });

  it('has no hook the cancel endpoint would run and the batch write skips', async () => {
    const { options } = await auth.$context;
    const organizationPlugin = options.plugins?.find(
      (plugin) => plugin.id === 'organization'
    );
    const hooks = organizationPlugin?.options?.organizationHooks ?? {};

    expect(organizationPlugin).toBeDefined();
    expect(hooks).not.toHaveProperty('beforeCancelInvitation');
    expect(hooks).not.toHaveProperty('afterCancelInvitation');
    expect(options.databaseHooks ?? {}).not.toHaveProperty('invitation');
  });
});
