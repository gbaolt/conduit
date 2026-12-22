import { oc } from '@orpc/contract';
import { openapi } from '@orpc/openapi';

import { organizationErrors } from '@/contracts/organizations';
import { ProfileInputSchema, ProfileSchema } from '@/schemas/profiles';

const { NOT_FOUND } = organizationErrors;

export const getProfileContract = oc
  .meta(openapi({ method: 'GET', path: '/members/{userId}/profile' }))
  .errors({ NOT_FOUND })
  .input(ProfileInputSchema)
  .output(ProfileSchema);
