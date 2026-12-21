import { Module } from '@nestjs/common';

import { IssueEventsService } from './application/issue-events.service';
import {
  ISSUE_PREVIEW_SECRET,
  IssuesService,
} from './application/issues.service';
import { IssuesRepository } from './domain/issues.repository';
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
  ],
  exports: [IssuesService, IssueEventsService],
})
export class IssuesModule {}
