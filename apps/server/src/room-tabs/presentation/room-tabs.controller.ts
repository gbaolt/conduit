import { contract } from '@conduit/contract';
import { Controller, Inject } from '@nestjs/common';
import { Implement } from '@orpc/nest';
import { implement } from '@orpc/server';

import { authorized } from '@/infrastructure/orpc/authorized';
import { workspaceMember } from '@/infrastructure/orpc/workspace-member';
import { arcjet } from '@/infrastructure/security/procedure.middleware';
import { RoomTabsService } from '@/room-tabs/application/room-tabs.service';
import type { RoomViewer } from '@/rooms/application/rooms.service';

function viewerOf(context: {
  user: { id: string };
  organizationId: string;
  workspaceRole: RoomViewer['workspaceRole'];
}): RoomViewer {
  return {
    userId: context.user.id,
    organizationId: context.organizationId,
    workspaceRole: context.workspaceRole,
  };
}

@Controller()
export class RoomTabsController {
  constructor(
    @Inject(RoomTabsService) private readonly tabsService: RoomTabsService
  ) {}

  @Implement(contract.roomTabs.get)
  get() {
    return implement(contract.roomTabs.get)
      .use(authorized)
      .use(arcjet.read)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.tabsService.get(viewerOf(context), input.roomId)
      );
  }

  @Implement(contract.roomTabs.setLayout)
  setLayout() {
    return implement(contract.roomTabs.setLayout)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.tabsService.setLayout(viewerOf(context), input)
      );
  }

  @Implement(contract.roomTabs.createFolder)
  createFolder() {
    return implement(contract.roomTabs.createFolder)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.tabsService.createFolder(viewerOf(context), input)
      );
  }

  @Implement(contract.roomTabs.renameFolder)
  renameFolder() {
    return implement(contract.roomTabs.renameFolder)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.tabsService.renameFolder(viewerOf(context), input)
      );
  }

  @Implement(contract.roomTabs.deleteFolder)
  deleteFolder() {
    return implement(contract.roomTabs.deleteFolder)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.tabsService.deleteFolder(viewerOf(context), input.folderId)
      );
  }

  @Implement(contract.roomTabs.addBookmark)
  addBookmark() {
    return implement(contract.roomTabs.addBookmark)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.tabsService.addBookmark(viewerOf(context), input)
      );
  }

  @Implement(contract.roomTabs.updateBookmark)
  updateBookmark() {
    return implement(contract.roomTabs.updateBookmark)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.tabsService.updateBookmark(viewerOf(context), input)
      );
  }

  @Implement(contract.roomTabs.moveBookmark)
  moveBookmark() {
    return implement(contract.roomTabs.moveBookmark)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.tabsService.moveBookmark(viewerOf(context), input)
      );
  }

  @Implement(contract.roomTabs.removeBookmark)
  removeBookmark() {
    return implement(contract.roomTabs.removeBookmark)
      .use(authorized)
      .use(arcjet.write)
      .use(workspaceMember)
      .handler(({ context, input }) =>
        this.tabsService.removeBookmark(viewerOf(context), input.bookmarkId)
      );
  }
}
