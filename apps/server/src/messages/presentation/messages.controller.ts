import { performance } from 'node:perf_hooks';

import { contract } from '@conduit/contract';
import { Controller, Inject } from '@nestjs/common';
import { Implement } from '@orpc/nest';
import { implement } from '@orpc/server';
import { waitUntil } from '@vercel/functions';

import {
  appendServerTiming,
  authorized,
} from '@/infrastructure/orpc/authorized';
import { workspaceMember } from '@/infrastructure/orpc/workspace-member';
import { arcjet } from '@/infrastructure/security/procedure.middleware';
import { LinkPreviewsService } from '@/messages/application/link-previews.service';
import {
  MessagesService,
  type MessageViewer,
} from '@/messages/application/messages.service';
import { PushNotificationsService } from '@/notifications/application/push-notifications.service';
import { SearchSyncService } from '@/search/application/search-sync.service';

function viewerOf(context: {
  user: { id: string };
  organizationId: string;
  workspaceRole: MessageViewer['workspaceRole'];
}): MessageViewer {
  return {
    userId: context.user.id,
    organizationId: context.organizationId,
    workspaceRole: context.workspaceRole,
  };
}

@Controller()
export class MessagesController {
  constructor(
    @Inject(MessagesService) private readonly messagesService: MessagesService,
    @Inject(LinkPreviewsService)
    private readonly linkPreviews: LinkPreviewsService,
    @Inject(PushNotificationsService)
    private readonly notifications: PushNotificationsService,
    @Inject(SearchSyncService) private readonly searchSync: SearchSyncService
  ) {}

  @Implement(contract.messages.list)
  list() {
    return implement(contract.messages.list)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.list(viewerOf(context), input)
      );
  }

  @Implement(contract.messages.get)
  get() {
    return implement(contract.messages.get)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.get(viewerOf(context), input.messageId)
      );
  }

  @Implement(contract.messages.listReplies)
  listReplies() {
    return implement(contract.messages.listReplies)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.listReplies(viewerOf(context), input)
      );
  }

  @Implement(contract.messages.send)
  send() {
    return implement(contract.messages.send)
      .use(authorized)
      .use(arcjet.writeWithWorkspace)
      .handler(async ({ context, input }) => {
        const start = performance.now();
        try {
          const sent = await this.messagesService.send(
            viewerOf(context),
            input
          );
          // A null txid is a retried send, whose first send already fetched the preview.
          if (sent.txid) {
            waitUntil(this.linkPreviews.attach(sent.message));
            waitUntil(this.notifications.dispatchMessage(sent.message));
            waitUntil(this.searchSync.drainQuietly(context.organizationId));
          }
          return sent;
        } finally {
          appendServerTiming(
            context.response,
            'service',
            performance.now() - start
          );
        }
      });
  }

  @Implement(contract.messages.edit)
  edit() {
    return implement(contract.messages.edit)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(async ({ context, input }) => {
        const edited = await this.messagesService.edit(
          viewerOf(context),
          input.messageId,
          input.body
        );
        waitUntil(this.searchSync.drainQuietly(context.organizationId));
        return edited;
      });
  }

  @Implement(contract.messages.delete)
  delete() {
    return implement(contract.messages.delete)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(async ({ context, input }) => {
        const deleted = await this.messagesService.delete(
          viewerOf(context),
          input.messageId
        );
        waitUntil(this.searchSync.drainQuietly(context.organizationId));
        return deleted;
      });
  }

  @Implement(contract.messages.react)
  react() {
    return implement(contract.messages.react)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.react(
          viewerOf(context),
          input.messageId,
          input.emoji
        )
      );
  }

  @Implement(contract.messages.unreact)
  unreact() {
    return implement(contract.messages.unreact)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.unreact(
          viewerOf(context),
          input.messageId,
          input.emoji
        )
      );
  }

  @Implement(contract.messages.pin)
  pin() {
    return implement(contract.messages.pin)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.pin(viewerOf(context), input.messageId)
      );
  }

  @Implement(contract.messages.unpin)
  unpin() {
    return implement(contract.messages.unpin)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.unpin(viewerOf(context), input.messageId)
      );
  }

  @Implement(contract.messages.listPinned)
  listPinned() {
    return implement(contract.messages.listPinned)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.listPinned(viewerOf(context), input.roomId)
      );
  }

  @Implement(contract.messages.removeLinkPreview)
  removeLinkPreview() {
    return implement(contract.messages.removeLinkPreview)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.removeLinkPreview(
          viewerOf(context),
          input.messageId
        )
      );
  }

  @Implement(contract.saved.add)
  save() {
    return implement(contract.saved.add)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.save(viewerOf(context), input.messageId)
      );
  }

  @Implement(contract.saved.remove)
  unsave() {
    return implement(contract.saved.remove)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.messagesService.unsave(viewerOf(context), input.messageId)
      );
  }

  @Implement(contract.saved.clear)
  clearSaved() {
    return implement(contract.saved.clear)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context }) =>
        this.messagesService.clearSaved(viewerOf(context))
      );
  }

  @Implement(contract.saved.list)
  listSaved() {
    return implement(contract.saved.list)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context }) =>
        this.messagesService.listSaved(viewerOf(context))
      );
  }

  @Implement(contract.threads.list)
  listThreads() {
    return implement(contract.threads.list)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context }) =>
        this.messagesService.listThreads(viewerOf(context))
      );
  }
}
