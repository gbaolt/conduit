import { Module } from '@nestjs/common';

import { FilesModule } from '@/files/files.module';
import { IssuesModule } from '@/issues/issues.module';
import { RoomsModule } from '@/rooms/rooms.module';
import { WorkspacesModule } from '@/workspaces/workspaces.module';

import { ProfilesService } from './application/profiles.service';
import { ProfilesController } from './presentation/profiles.controller';

@Module({
  imports: [WorkspacesModule, RoomsModule, IssuesModule, FilesModule],
  controllers: [ProfilesController],
  providers: [ProfilesService],
})
export class ProfilesModule {}
