import { Module } from '@nestjs/common';

import { AiModule } from '@/ai/ai.module';
import { IssuesModule } from '@/issues/issues.module';

import { FeedService } from './application/feed.service';
import { IssueAssignmentActivity } from './application/issue-assignment-activity';
import { FeedRepository } from './domain/feed.repository';
import { PrismaFeedRepository } from './infrastructure/prisma-feed.repository';
import { FeedController } from './presentation/feed.controller';

@Module({
  imports: [AiModule, IssuesModule],
  controllers: [FeedController],
  providers: [
    FeedService,
    IssueAssignmentActivity,
    { provide: FeedRepository, useClass: PrismaFeedRepository },
  ],
  exports: [FeedRepository],
})
export class FeedModule {}
