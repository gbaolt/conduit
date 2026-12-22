import { contract } from '@conduit/contract';
import { Controller, Inject } from '@nestjs/common';
import { Implement } from '@orpc/nest';
import { implement } from '@orpc/server';

import { authorized } from '@/infrastructure/orpc/authorized';
import { workspaceMember } from '@/infrastructure/orpc/workspace-member';
import { arcjet } from '@/infrastructure/security/procedure.middleware';

import { ProfilesService } from '../application/profiles.service';

@Controller()
export class ProfilesController {
  constructor(
    @Inject(ProfilesService) private readonly profiles: ProfilesService
  ) {}

  @Implement(contract.profiles.get)
  get() {
    return implement(contract.profiles.get)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.profiles.get(
          {
            userId: context.user.id,
            organizationId: context.organizationId,
            workspaceRole: context.workspaceRole,
          },
          input.userId
        )
      );
  }
}
