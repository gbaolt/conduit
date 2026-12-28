import { readdirSync } from 'node:fs';

import { retiredUiImports } from '@conduit/config/eslint/base';
import { nextJsConfig } from '@conduit/config/eslint/next-js';
import conduit from '@conduit/config/eslint/plugin';

// Each feature lists the features it may import. Adding an edge here is the
// review point for a new cross-feature dependency.
const featureDeps = {
  auth: [],
  onboarding: ['auth'],
  workspace: ['rooms', 'channels', 'dms'],
  rooms: ['workspace', 'messages', 'canvases', 'issues'],
  channels: ['rooms'],
  dms: ['rooms'],
  messages: ['rooms', 'channels', 'dms', 'issues'],
  // Issues show in a room's tab, as message cards, in search and in Activity, and later on the Issues page.
  issues: ['rooms', 'messages'],
  feed: ['rooms', 'messages', 'issues'],
  threads: ['rooms', 'messages'],
  directories: ['workspace', 'channels'],
  files: ['rooms', 'messages'],
  saved: ['messages'],
  search: ['rooms', 'messages', 'files', 'ask', 'issues'],
  ask: ['rooms', 'messages'],
  // A canvas embeds issues by id, loaded with each viewer's own access.
  canvases: ['rooms', 'workspace', 'messages', 'issues'],
  // A member's profile, opened from anywhere, joins the issues and files shared with them.
  profiles: ['messages', 'issues'],
};

const services = [
  'activity',
  'ask',
  'auth',
  'canvases',
  'channels',
  'dms',
  'feed',
  'files',
  'issues',
  'messages',
  'notifications',
  'profiles',
  'room-library',
  'room-tabs',
  'rooms',
  'search',
  'workspaces',
];

function assertFolders(dir, names, fix) {
  const folders = readdirSync(new URL(`./src/${dir}`, import.meta.url), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const unlisted = folders.filter((name) => !names.includes(name));
  const stale = names.filter((name) => !folders.includes(name));
  if (unlisted.length > 0 || stale.length > 0) {
    throw new Error(
      `src/${dir} and its list in apps/client/eslint.config.mjs disagree (unlisted: ${unlisted.join(', ') || 'none'}; stale: ${stale.join(', ') || 'none'}). ${fix}`
    );
  }
}

assertFolders(
  'features',
  Object.keys(featureDeps),
  'A folder under features/ is a domain. Code that renders only inside a room goes in features/rooms/components/<area>/. See .agents/skills/conduit-structure.'
);
assertFolders(
  'services',
  services,
  'Add the new services/<domain>/ folder to the services list.'
);

const roomKinds = ['channels', 'dms'];

const roomMessage = (layer) =>
  `Room kinds stay independent: put code both kinds need in ${layer}/rooms, and import it from there.`;

const scope = (path) => [path, `${path}/**`];

// Matches these paths and what is below them, by `@/` alias or by a relative path of any depth.
const reaching = (...paths) =>
  `^(?:@|\\.{1,2})/(?:.*/)?(?:${paths.join('|')})(?:/|$)`;

const orpc = {
  regex: reaching('lib/orpc'),
  message: 'Reach the API through a query or hook in services/<domain>/.',
};

const authClient = {
  regex: reaching('services/auth/client'),
  message: 'Call auth through a hook in services/auth/hooks.ts.',
};

// The editor never reaches app data, so it can move to a package once a second app needs it.
const editorAppCode = {
  regex: reaching('features', 'services'),
  message:
    'components/editor/ sits below features/ and services/. Pass the data or the component in from the caller.',
};

const editorBlocks = {
  regex: reaching('blocks'),
  message:
    'editor/core is what the composer and canvases share, and editor/blocks is canvas only. Move what both need into editor/core.',
};

function featureRules(feature) {
  const allowed = new Set([feature, ...featureDeps[feature]]);
  const blocked = Object.keys(featureDeps).filter((f) => !allowed.has(f));
  const isRoom = feature === 'rooms' || roomKinds.includes(feature);
  const roomBlocked = blocked.filter((f) => isRoom && roomKinds.includes(f));
  const otherBlocked = blocked.filter((f) => !roomBlocked.includes(f));

  return [
    roomBlocked.length > 0 && {
      group: roomBlocked.flatMap((f) => scope(`@/features/${f}`)),
      message: roomMessage('features'),
    },
    otherBlocked.length > 0 && {
      group: otherBlocked.flatMap((f) => scope(`@/features/${f}`)),
      message: `features/${feature} imports only ${[...allowed].join(', ')}. Move code a second feature needs up to components/, hooks/ or lib/, or add the edge to featureDeps in apps/client/eslint.config.mjs.`,
    },
    orpc,
    feature !== 'auth' && authClient,
  ].filter(Boolean);
}

function serviceRules(service) {
  const isRoom = service === 'rooms' || roomKinds.includes(service);
  const roomBlocked = isRoom ? roomKinds.filter((k) => k !== service) : [];

  return [
    {
      group: scope('@/features'),
      message:
        'services/ sits below features/. Move what this needs into services/ or lib/.',
    },
    roomBlocked.length > 0 && {
      group: roomBlocked.flatMap((s) => scope(`@/services/${s}`)),
      message: roomMessage('services'),
    },
  ].filter(Boolean);
}

const searchParams = {
  name: 'next/navigation',
  importNames: ['useSearchParams'],
  message:
    'Read and set search params with nuqs (useQueryState / useQueryStates). See DESIGN.md › Code style.',
};

const throwingFetch = {
  selector:
    'CallExpression[callee.property.name="fetchQuery"]:not(MemberExpression[property.name="catch"] > CallExpression.object)',
  message:
    'fetchQuery throws when the API refuses (a 429, a deploy, a 5xx), and a server render that throws loses the whole page. Chain .catch() and render without the data, or load it in the browser with useQuery.',
};

// Entry files sit at `editor/core/<name>` and `editor/blocks/<name>`, and everything below them is internal.
const editorInternals = {
  regex: reaching('editor/(?:core|blocks)/[^/]+/[^/]+'),
  message:
    'Import the editor through an entry file: editor/core/<name> or editor/blocks/<name>. Export what is missing from there.',
};

const restrict = (files, patterns, dynamicPatterns = patterns) => {
  const optionsFor = (group) => ({
    patterns: [...group, retiredUiImports],
    paths: [searchParams],
  });
  return {
    files,
    plugins: { conduit },
    rules: {
      'no-restricted-imports': ['error', optionsFor(patterns)],
      'conduit/no-restricted-dynamic-imports': [
        'error',
        optionsFor(dynamicPatterns),
      ],
    },
  };
};

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nextJsConfig,
  restrict(
    ['src/app/**', 'src/components/**', 'src/hooks/**'],
    [orpc, authClient, editorInternals]
  ),
  // These replace the rule above for the editor. `editorAppCode` already covers `authClient`.
  restrict(['src/components/editor/**'], [orpc, editorAppCode]),
  restrict(
    ['src/components/editor/core/**'],
    [orpc, editorAppCode, editorBlocks]
  ),
  restrict(['src/lib/**'], [editorInternals]),
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/__tests__/**'],
    rules: { 'no-restricted-syntax': ['error', throwingFetch] },
  },
  {
    files: ['src/app/(dashboard)/**/page.tsx'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          property: 'prefetchQuery',
          message:
            'A dashboard page renders on the server on every in-app click, so a prefetch here spends the user’s API rate limit per navigation. Load the data in the browser with useQuery; the layout already prefetches for the first load.',
        },
      ],
    },
  },
  ...Object.keys(featureDeps).map((feature) => {
    const patterns = [...featureRules(feature), editorInternals];
    return restrict(
      [`src/features/${feature}/**`],
      patterns,
      // A test reads its own mock of the client with `await import('@/lib/orpc')`.
      patterns.filter((pattern) => pattern !== orpc)
    );
  }),
  ...services.map((service) =>
    restrict(
      [`src/services/${service}/**`],
      [...serviceRules(service), editorInternals]
    )
  ),
  {
    files: ['src/features/**/components/**/*.tsx', 'src/components/**/*.tsx'],
    ignores: ['src/components/editor/**'],
    plugins: { conduit },
    rules: { 'conduit/family-prefix': 'error' },
  },
  {
    files: ['src/**/*.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        throwingFetch,
        {
          // A render prop hands the element to a primitive, and a file input has no primitive.
          selector:
            'JSXOpeningElement[name.name=/^(button|input|select|textarea|table|dialog|fieldset|legend|label)$/]:not(JSXAttribute > JSXExpressionContainer > JSXElement > JSXOpeningElement):not(:has(JSXAttribute[name.name="type"][value.value="file"]))',
          message:
            'Just use shadcn: build controls and forms (Field) from @conduit/ui/components/*. When the primitive is missing, add the shadcn component to packages/ui first.',
        },
        {
          selector: 'Literal[value=/\\btext-primary\\b(?!-)/]',
          message:
            'Links and mention pills use text-link (--color-link), not text-primary. See DESIGN.md › Color.',
        },
        {
          selector:
            ':matches(JSXElement, JSXFragment) > JSXExpressionContainer > ConditionalExpression[alternate.type="Literal"][alternate.raw="null"]',
          message:
            'Use `cond && (…)`. Keep the ternary only when cond is a number, with an eslint-disable-next-line. See DESIGN.md › Code style.',
        },
      ],
    },
  },
];
