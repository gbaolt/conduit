import { Module } from '@nestjs/common';

import { IssueEventsService } from './application/issue-events.service';
import {
  ISSUE_PREVIEW_SECRET,
  IssuesService,
} from './application/issues.service';
import { AssignedIssuesRepository } from './domain/assigned-issues.repository';
import { IssuesRepository } from './domain/issues.repository';
import { PrismaAssignedIssuesRepository } from './infrastructure/prisma-assigned-issues.repository';
import { PrismaIssuesRepository } from './infrastructure/prisma-issues.repository';
import { IssuesController } from './presentation/issues.controller';

@Module({
  controllers: [IssuesController],
  providers: [
    IssuesService,
    IssueEventsService,
    {
      provide: ISSUE_PREVIEW_SECRET,
      useFactory: () => {
        const secret = process.env.BETTER_AUTH_SECRET;
        if (!secret) throw new Error('Missing BETTER_AUTH_SECRET');
        return secret;
      },
    },
    { provide: IssuesRepository, useClass: PrismaIssuesRepository },
    {
      provide: AssignedIssuesRepository,
      useClass: PrismaAssignedIssuesRepository,
    },
  ],
  exports: [IssuesService, IssueEventsService, AssignedIssuesRepository],
})
export class IssuesModule {}
