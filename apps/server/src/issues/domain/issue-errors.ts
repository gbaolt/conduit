import { type Issue, issueErrors } from '@conduit/contract';

import { DomainError } from '@/shared/domain/domain-error';

export function issueError(
  code: keyof typeof issueErrors,
  data?: { current: Issue } | { field: 'prefix' }
) {
  return new DomainError(code, issueErrors[code].message, data);
}
