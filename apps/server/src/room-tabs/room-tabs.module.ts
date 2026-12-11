import { Module } from '@nestjs/common';

import { RoomsModule } from '@/rooms/rooms.module';

import { RoomTabsService } from './application/room-tabs.service';
import { RoomTabsRepository } from './domain/room-tabs.repository';
import { PrismaRoomTabsRepository } from './infrastructure/prisma-room-tabs.repository';
import { RoomTabsController } from './presentation/room-tabs.controller';

@Module({
  imports: [RoomsModule],
  controllers: [RoomTabsController],
  providers: [
    RoomTabsService,
    { provide: RoomTabsRepository, useClass: PrismaRoomTabsRepository },
  ],
})
export class RoomTabsModule {}
