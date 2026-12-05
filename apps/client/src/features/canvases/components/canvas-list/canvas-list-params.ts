import { parseAsString, parseAsStringLiteral } from 'nuqs';

export const SCOPES = [
  { value: 'all', label: 'All' },
  { value: 'channel', label: 'Channel' },
  { value: 'shared', label: 'Shared with me' },
] as const;

export const canvasListParams = {
  scope: parseAsStringLiteral(SCOPES.map((scope) => scope.value)).withDefault(
    'all'
  ),
  q: parseAsString.withDefault(''),
};
