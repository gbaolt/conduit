import { Inject, Injectable } from '@nestjs/common';

import { PrismaService } from '@/infrastructure/database/prisma.service';
import type { SavedMessagesRepository } from '@/messages/domain/saved-messages.repository';

import { messageIssueInclude, toMessage } from './prisma-messages.repository';

/** A member's bookmarks. The primary key on `(userId, messageId)` keeps each message saved once. */
@Injectable()
export class PrismaSavedMessagesRepository implements SavedMessagesRepository {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async add(userId: string, messageId: string) {
    await this.db.savedMessage.createMany({
      data: { userId, messageId },
      skipDuplicates: true,
    });
  }

  async remove(userId: string, messageId: string) {
    await this.db.savedMessage.deleteMany({ where: { userId, messageId } });
  }

  async clear(userId: string, roomIds: string[]) {
    await this.db.savedMessage.deleteMany({
      where: { userId, message: { roomId: { in: roomIds } } },
    });
  }

  async list(userId: string, roomIds: string[], limit: number) {
    const rows = await this.db.savedMessage.findMany({
      where: {
        userId,
        message: { roomId: { in: roomIds }, deletedAt: null },
      },
      include: {
        message: {
          include: {
            room: { select: { name: true, kind: true } },
            ...messageIssueInclude,
          },
        },
      },
      orderBy: [{ savedAt: 'desc' }, { messageId: 'desc' }],
      take: limit,
    });

    return rows.map(({ message, savedAt }) => ({
      message: toMessage(message),
      // A DM stores its key in `name`, and shows no name.
      channelName: message.room.kind === 'DM' ? null : message.room.name,
      savedAt,
    }));
  }
}
