import {
  type BulkResult,
  canWorkspace,
  skipReason,
  type WorkspaceAction,
} from '@conduit/contract';
import { Inject, Injectable } from '@nestjs/common';

import { bulkSkipReason } from '@/organizations/domain/bulk-skip-reason';
import { organizationError } from '@/organizations/domain/organization-errors';
import {
  WorkspaceMembersRepository,
  type WorkspaceMemberTarget,
} from '@/workspaces/domain/workspace-members.repository';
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

    const unique = [...new Set(ids)];
    let targets: WorkspaceMemberTarget[];
    try {
      targets = await this.members.findMembers(viewer.organizationId, unique);
    } catch (error) {
      const reason = bulkSkipReason(error);
      return { done: [], skipped: unique.map((id) => ({ id, reason })) };
    }
    const byId = new Map(targets.map((target) => [target.memberId, target]));
    const result: BulkResult = { done: [], skipped: [] };
    for (const id of unique) {
      const target = byId.get(id);
      const reason = target
        ? skipReason(action, viewer.workspaceRole, {
            role: target.role,
            isSelf: target.userId === viewer.userId,
          })
        : 'not_found';
      if (reason) result.skipped.push({ id, reason });
      else result.done.push(id);
    }

    if (result.done.length > 0) {
      if (action === 'deactivate') {
        await this.members.deactivateMany(result.done, viewer.userId);
      } else {
        await this.members.reactivateMany(result.done);
      }
    }
    return result;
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
