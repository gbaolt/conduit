import { oc } from '@orpc/contract';
import { openapi } from '@orpc/openapi';

import { roomErrors } from '@/contracts/rooms';
import {
  ListRoomLibraryInputSchema,
  ListRoomLibraryOutputSchema,
} from '@/schemas/room-library';

const { NOT_FOUND } = roomErrors;

export const listRoomLibraryContract = oc
  .meta(openapi({ method: 'GET', path: '/rooms/{roomId}/library' }))
  .errors({ NOT_FOUND })
  .input(ListRoomLibraryInputSchema)
  .output(ListRoomLibraryOutputSchema);
