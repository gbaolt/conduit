import { contract } from '@conduit/contract';
import { Controller, Inject } from '@nestjs/common';
import { Implement } from '@orpc/nest';
import { implement } from '@orpc/server';

import { authorized } from '@/infrastructure/orpc/authorized';
import { workspaceMember } from '@/infrastructure/orpc/workspace-member';
import { arcjet } from '@/infrastructure/security/procedure.middleware';
import { RoomLibraryService } from '@/room-library/application/room-library.service';

@Controller()
export class RoomLibraryController {
  constructor(
    @Inject(RoomLibraryService) private readonly library: RoomLibraryService
  ) {}

  @Implement(contract.roomLibrary.list)
  list() {
    return implement(contract.roomLibrary.list)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.library.list(
          {
            userId: context.user.id,
            organizationId: context.organizationId,
            workspaceRole: context.workspaceRole,
          },
          input
        )
      );
  }
}
