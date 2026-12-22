import { type Profile, PROFILE_ISSUES_MAX } from '@conduit/contract';
import type { Prisma } from '@generated/prisma/client';
import { Inject, Injectable } from '@nestjs/common';

import { PrismaService } from '@/infrastructure/database/prisma.service';
import { accessibleRoomWhere } from '@/rooms/infrastructure/prisma-rooms.repository';

import type { AssignedIssuesRepository } from '../domain/assigned-issues.repository';
import { issueError } from '../domain/issue-errors';
import type { IssueScope } from '../domain/issues.repository';
import { issueOrder } from './issue-order';

@Injectable()
export class PrismaAssignedIssuesRepository implements AssignedIssuesRepository {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async open(
    scope: IssueScope,
    targetUserId: string
  ): Promise<Profile['issues']> {
    const where: Prisma.IssueWhereInput = {
      organizationId: scope.organizationId,
      assigneeId: targetUserId,
      deletedAt: null,
      status: { notIn: ['DONE', 'CANCELED'] },
      room: { ...accessibleRoomWhere(scope), kind: 'CHANNEL' },
    };
    const [rows, total] = await Promise.all([
      this.db.issue.findMany({
        where,
        select: {
          id: true,
          roomId: true,
          room: { select: { issuePrefix: true } },
          number: true,
          title: true,
          status: true,
          dueDate: true,
        },
        orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, ...issueOrder],
        take: PROFILE_ISSUES_MAX,
      }),
      this.db.issue.count({ where }),
    ]);
    const items = rows.map(({ room, number, dueDate, ...issue }) => {
      if (!room.issuePrefix) throw issueError('NOT_FOUND');
      return {
        ...issue,
        key: `${room.issuePrefix}-${number}`,
        dueDate: dueDate?.toISOString().slice(0, 10) ?? null,
      };
    });
    return { items, total };
  }
}
