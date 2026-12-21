import type { IssueChange } from '@conduit/contract';
import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class IssueEventsService {
  private readonly listeners = new Set<
    (event: IssueChange) => void | Promise<void>
  >();
  private readonly logger = new Logger(IssueEventsService.name);

  subscribe(listener: (event: IssueChange) => void | Promise<void>) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async publish(event: IssueChange) {
    await Promise.all(
      [...this.listeners].map(async (listener) => {
        try {
          await listener(event);
        } catch (error) {
          this.logger.error('Issue change subscriber failed.', error);
        }
      })
    );
  }
}
