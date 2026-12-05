import type { BulkSkipReason } from '@conduit/contract';

import { DomainError } from '@/shared/domain/domain-error';

export function bulkSkipReason(error: unknown): BulkSkipReason {
  if (error instanceof DomainError) {
    switch (error.code) {
      case 'NOT_FOUND':
      case 'INVITATION_NOT_FOUND':
        return 'not_found';
      case 'FORBIDDEN':
        return 'forbidden';
      case 'LAST_OWNER':
        return 'last_owner';
    }
  }
  throw error;
}
