import { roomTabErrors } from '@conduit/contract';

import { DomainError } from '@/shared/domain/domain-error';

export function roomTabError(
  code: keyof typeof roomTabErrors,
  message?: string
) {
  return new DomainError(code, message ?? roomTabErrors[code].message);
}
