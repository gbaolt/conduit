import type { IssueChange } from '@conduit/contract';
import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import { FeedRepository } from '@/feed/domain/feed.repository';
import { IssueEventsService } from '@/issues/application/issue-events.service';

/** Puts each issue assigned to a member in their Activity, once per assignment, after the change commits. */
@Injectable()
export class IssueAssignmentActivity implements OnModuleInit, OnModuleDestroy {
  private unsubscribe?: () => void;

  constructor(
    @Inject(IssueEventsService) private readonly events: IssueEventsService,
    @Inject(FeedRepository) private readonly feed: FeedRepository
  ) {}

  onModuleInit() {
    this.unsubscribe = this.events.subscribe((change) => this.record(change));
  }

  onModuleDestroy() {
    this.unsubscribe?.();
  }

  async record(change: IssueChange) {
    const assigneeId = change.assignment?.after;
    if (change.kind === 'deleted' || !assigneeId) return;
    await this.feed.recordIssueAssignment({
      issueId: change.issueId,
      revision: change.revision,
      assigneeId,
    });
  }
}
