import { Module } from '@nestjs/common';

import { IssueEventsService } from './application/issue-events.service';
import { IssuesService } from './application/issues.service';
import { IssuesRepository } from './domain/issues.repository';
import { PrismaIssuesRepository } from './infrastructure/prisma-issues.repository';
import { IssuesController } from './presentation/issues.controller';

@Module({
  controllers: [IssuesController],
  providers: [
    IssuesService,
    IssueEventsService,
    { provide: IssuesRepository, useClass: PrismaIssuesRepository },
  ],
  exports: [IssuesService, IssueEventsService],
})
export class IssuesModule {}
