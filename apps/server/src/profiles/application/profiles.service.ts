import { type Profile, PROFILE_FILES_MAX } from '@conduit/contract';
import { Inject, Injectable } from '@nestjs/common';

import { FilesService } from '@/files/application/files.service';
import { AssignedIssuesRepository } from '@/issues/domain/assigned-issues.repository';
import { organizationError } from '@/organizations/domain/organization-errors';
import type { RoomViewer } from '@/rooms/application/rooms.service';
import { RoomsRepository } from '@/rooms/domain/rooms.repository';
import { WorkspaceMembersRepository } from '@/workspaces/domain/workspace-members.repository';

@Injectable()
export class ProfilesService {
  constructor(
    @Inject(WorkspaceMembersRepository)
    private readonly members: WorkspaceMembersRepository,
    @Inject(RoomsRepository) private readonly rooms: RoomsRepository,
    @Inject(AssignedIssuesRepository)
    private readonly issues: AssignedIssuesRepository,
    @Inject(FilesService) private readonly files: FilesService
  ) {}

  async get(viewer: RoomViewer, userId: string): Promise<Profile> {
    const status = await this.members.findStatus(viewer.organizationId, userId);
    if (status === null) throw organizationError('NOT_FOUND');

    const filters = { uploaderId: userId };
    const [channels, issues, { files }, counts] = await Promise.all([
      status === 'active' ? this.rooms.sharedChannels(viewer, userId) : [],
      this.issues.open(viewer, userId),
      this.files.list(viewer, { ...filters, limit: PROFILE_FILES_MAX }),
      this.files.counts(viewer, filters),
    ]);
    return {
      channels,
      issues,
      files: {
        items: files,
        total: Object.values(counts).reduce((total, count) => total + count, 0),
      },
    };
  }
}
