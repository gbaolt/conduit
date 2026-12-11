import { Module } from '@nestjs/common';

import { RoomsModule } from '@/rooms/rooms.module';
import { WorkspacesModule } from '@/workspaces/workspaces.module';

import { RoomLibraryService } from './application/room-library.service';
import { RoomLibraryRepository } from './domain/room-library.repository';
import { PrismaRoomLibraryRepository } from './infrastructure/prisma-room-library.repository';
import { RoomLibraryController } from './presentation/room-library.controller';

@Module({
  imports: [RoomsModule, WorkspacesModule],
  controllers: [RoomLibraryController],
  providers: [
    RoomLibraryService,
    { provide: RoomLibraryRepository, useClass: PrismaRoomLibraryRepository },
  ],
})
export class RoomLibraryModule {}
