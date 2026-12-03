import {
  type BulkResult,
  canWorkspace,
  skipReason,
  type WorkspaceAction,
} from '@conduit/contract';
import { Inject, Injectable } from '@nestjs/common';

import { organizationError } from '@/organizations/domain/organization-errors';
import { runBulk } from '@/organizations/domain/run-bulk';
import { WorkspaceMembersRepository } from '@/workspaces/domain/workspace-members.repository';
import type { WorkspaceViewer } from '@/workspaces/domain/workspace-viewer';

@Injectable()
export class WorkspaceMembersService {
  constructor(
    @Inject(WorkspaceMembersRepository)
    private readonly members: WorkspaceMembersRepository
  ) {}

  list(organizationId: string) {
    return this.members.list(organizationId);
  }

  async deactivate(viewer: WorkspaceViewer, memberId: string) {
    const target = await this.authorize(viewer, memberId, 'deactivate');
    await this.members.deactivate(target.memberId, viewer.userId);
  }

  async reactivate(viewer: WorkspaceViewer, memberId: string) {
    const target = await this.authorize(viewer, memberId, 'reactivate');
    await this.members.reactivate(target.memberId);
  }

  deactivateMany(viewer: WorkspaceViewer, ids: string[]) {
    return this.changeMany(viewer, ids, 'deactivate');
  }

  reactivateMany(viewer: WorkspaceViewer, ids: string[]) {
    return this.changeMany(viewer, ids, 'reactivate');
  }

  private async changeMany(
    viewer: WorkspaceViewer,
    ids: string[],
    action: 'deactivate' | 'reactivate'
  ): Promise<BulkResult> {
    if (!canWorkspace(action, viewer.workspaceRole)) {
      throw organizationError('FORBIDDEN');
    }

    return runBulk(ids, async (id) => {
      const target = await this.members.findMember(viewer.organizationId, id);
      if (!target) return 'not_found';
      const reason = skipReason(action, viewer.workspaceRole, {
        role: target.role,
        isSelf: target.userId === viewer.userId,
      });
      if (reason) return reason;
      if (action === 'deactivate') {
        await this.members.deactivate(id, viewer.userId);
      } else {
        await this.members.reactivate(id);
      }
      return null;
    });
  }

  private async authorize(
    viewer: WorkspaceViewer,
    memberId: string,
    action: WorkspaceAction
  ) {
    const target = await this.members.findMember(
      viewer.organizationId,
      memberId
    );
    if (!target) throw organizationError('NOT_FOUND');

    const allowed = canWorkspace(action, viewer.workspaceRole, {
      role: target.role,
      isSelf: target.userId === viewer.userId,
    });
    if (!allowed) throw organizationError('FORBIDDEN');

    return target;
  }
}
