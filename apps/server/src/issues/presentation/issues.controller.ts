import { performance } from 'node:perf_hooks';

import { contract } from '@conduit/contract';
import { Controller, Inject } from '@nestjs/common';
import { Implement } from '@orpc/nest';
import { implement } from '@orpc/server';

import {
  appendServerTiming,
  authorized,
} from '@/infrastructure/orpc/authorized';
import { workspaceMember } from '@/infrastructure/orpc/workspace-member';
import { arcjet } from '@/infrastructure/security/procedure.middleware';
import type { RoomViewer } from '@/rooms/application/rooms.service';

import { IssuesService } from '../application/issues.service';

function viewerOf(context: {
  user: { id: string };
  organizationId: string;
  workspaceRole: RoomViewer['workspaceRole'];
}): RoomViewer {
  return {
    userId: context.user.id,
    organizationId: context.organizationId,
    workspaceRole: context.workspaceRole,
  };
}

@Controller()
export class IssuesController {
  constructor(@Inject(IssuesService) private readonly issues: IssuesService) {}

  @Implement(contract.issues.enable)
  enable() {
    return implement(contract.issues.enable)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.issues.enable(viewerOf(context), input)
      );
  }

  @Implement(contract.issues.get)
  get() {
    return implement(contract.issues.get)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.issues.get(viewerOf(context), input)
      );
  }

  @Implement(contract.issues.list)
  list() {
    return implement(contract.issues.list)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.issues.list(viewerOf(context), input)
      );
  }

  @Implement(contract.issues.history)
  history() {
    return implement(contract.issues.history)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.issues.history(viewerOf(context), input)
      );
  }

  @Implement(contract.issues.preview)
  preview() {
    return implement(contract.issues.preview)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.issues.preview(viewerOf(context), input)
      );
  }

  @Implement(contract.issues.create)
  create() {
    return implement(contract.issues.create)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.issues.create(viewerOf(context), input)
      );
  }

  @Implement(contract.issues.update)
  update() {
    return implement(contract.issues.update)
      .use(authorized)
      .use(arcjet.writeWithWorkspace)
      .handler(async ({ context, input }) => {
        const start = performance.now();
        try {
          return await this.issues.update(viewerOf(context), input);
        } finally {
          appendServerTiming(
            context.response,
            'service',
            performance.now() - start
          );
        }
      });
  }

  @Implement(contract.issues.delete)
  remove() {
    return implement(contract.issues.delete)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.issues.delete(viewerOf(context), input)
      );
  }
}
