import { contract, issueErrors } from '@conduit/contract';
import {
  COMMON_ERROR_STATUS_MAP,
  ORPCError,
  walkProcedureContractsSync,
} from '@orpc/server';
import { isAPIError } from 'better-auth/api';

import { DomainError } from '@/shared/domain/domain-error';

/** HTTP status per error code, combining oRPC defaults with every `status` declared in `contract`. */
export const contractErrorStatusMap: Record<string, number> = {
  ...COMMON_ERROR_STATUS_MAP,
};

walkProcedureContractsSync(contract, (procedure) => {
  for (const [code, item] of Object.entries(procedure['~orpc'].errorMap)) {
    const status = (item as { status?: unknown } | undefined)?.status;
    if (typeof status === 'number') {
      contractErrorStatusMap[code] = status;
    }
  }
});

function toORPCError(error: unknown) {
  if (error instanceof DomainError) {
    const data =
      error.code === 'ISSUE_CONFLICT' || error.code === 'ISSUE_PREFIX_TAKEN'
        ? issueErrors[error.code].data.safeParse(error.data).data
        : undefined;
    return new ORPCError(error.code, { message: error.message, data });
  }

  if (isAPIError(error)) {
    return new ORPCError(String(error.status), {
      message: error.body?.message,
      cause: error,
    });
  }

  return error;
}

/** A stream is read after the procedure returns, so `translateErrors` never sees what it throws. */
export async function* translateStreamErrors<T>(
  stream: AsyncIterable<T>
): AsyncGenerator<T> {
  try {
    yield* stream;
  } catch (error) {
    throw toORPCError(error);
  }
}

/** Runs inside the procedure client, so oRPC still matches each error against the contract's error map. */
export async function translateErrors<T>({
  next,
}: {
  next: () => Promise<T>;
}): Promise<T> {
  try {
    return await next();
  } catch (error) {
    throw toORPCError(error);
  }
}
