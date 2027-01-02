# AGENTS.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 0. CodeGraph (required)

Index and query this repo through CodeGraph. Do this **before** Grep, Read, or Task-based code search. This overrides the CodeGraph MCP default that says not to run `init` yourself.

1. Find every index: any directory with `.codegraph/`.
2. Missing `.codegraph/` → `codegraph init <abs-path>`. Do not skip. Do not wait for the user.
3. For **each** index → `codegraph sync <abs-path>`. Do not query a stale graph. Re-sync after you write files in that tree.
4. Look up code with `codegraph_explore` (pass `projectPath` when not using the default index). Grep/Read only for configs, docs, generated files, or a detail the graph did not cover.

Do not start a session, a feature, or a bugfix by walking the tree with Grep/Read, only use them when codegraph fails.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Load skills before you code

Before you write code, load every skill whose row matches the task. Load them yourself; the user won't name them. The `conduit-*` skills live in `.agents/skills/<name>/SKILL.md`. An agent without a Skill tool reads that file directly.

Before building or changing UI, read `DESIGN.md`.

| When the task touches                                              | Load                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New files or folders, moved code, or a new feature                 | `conduit-structure`, `conduit-components`, `mattpocock-skills:codebase-design`                                                                                                                                                            |
| `packages/contract`, or oRPC procedures                            | `orpc-contract`                                                                                                                                                                                                                           |
| `apps/server/src`                                                  | `nestjs-best-practices`. The oRPC contract and Better Auth take precedence over its validation rules (`class-validator` DTOs, `ValidationPipe`), its auth rules (JWT, Passport), and its error rules (`HttpException`, exception filters) |
| Workspaces, members, invitations, or roles                         | `organization-best-practices`                                                                                                                                                                                                             |
| `apps/server/database/`, or a server request that fails with a 500 | `conduit-database`, `database-deslop`. `conduit-database` wins on migration naming and on approval before database writes                                                                                                                 |
| Raw SQL, or a Prisma query or transaction, in `apps/server/src`    | `conduit-database`, `database-deslop`, with the same precedence                                                                                                                                                                           |
| Components, hooks, effects, or a `packages/ui` variant             | `conduit-components`, `vercel-react-best-practices`, `vercel-composition-patterns`                                                                                                                                                        |
| A blocking-prerender or "uncached data" error                      | `next-cache-components-adoption`                                                                                                                                                                                                          |
| A new route, layout, or Suspense boundary, or a slow navigation    | `next-cache-components-optimizer`                                                                                                                                                                                                         |
| `<Link>` prefetching, or what a navigation shows before the click  | `next-partial-prefetching-optimizer`                                                                                                                                                                                                      |
| How canvas edits are saved, streamed, or caught up                 | `verify-canvas-sync`                                                                                                                                                                                                                      |
| A change in `apps/client` that you are about to report as done     | `next-dev-loop`                                                                                                                                                                                                                           |
| Proving a change in the running app, or the user asks to verify it | `verify-conduit`. Its report and your reply include screenshots                                                                                                                                                                           |

## 3. Repository workflow

- Open every PR against `staging`. A finished project lands on `main` through one final PR from `staging`.
- Write commit messages as conventional commits. commitlint rejects a body line of 100 characters or more.
- When asked to commit, stage only the hunks this session wrote. Other uncommitted edits in the tree stay out of the commit, unchanged. <!-- 2026-11-14: "just commit the changes in this thread only" -->
- When comparing model or provider cost, list every tier the provider offers and include cache read and cache write prices. <!-- 2026-11-14: "what's the cheapest tier? have you considered the cache read and cache write pricing?" -->
- End your reply with the checks you ran and the checks you skipped.
- To check a signed-in flow, sign up a test account with a `delivered+<tag>@resend.dev` address, mark it verified in the dev database, and list the test data you left behind. Never seed production. <!-- 2026-11-14: "show me screenshots, you can create a test account to access the app" -->

## 4. Database

These rules cover Prisma 7 and Postgres on Neon, in migrations and in `apps/server/src`.

- Enforce an invariant in the database, not only in TypeScript. Write what `schema.prisma` can't declare, such as a `CHECK`, in the migration's SQL.
- Put writes that must succeed together in one `$transaction`, and send every query inside it through `tx`.
- When a write depends on a row you read, lock that row first with `FOR UPDATE` or `FOR NO KEY UPDATE`, in the same transaction. When it depends on a set of rows, take `pg_advisory_xact_lock` in its own statement before you read the set.
- Back every find-or-create with a unique constraint, and handle the lost race with `ON CONFLICT`, `skipDuplicates`, or a caught `P2002`.
- Scope every query by id to the viewer's workspace and access. Check that each scoping value is present first, because Prisma can read an `undefined` filter as no filter.
- Pass values to raw SQL through tagged `$queryRaw` and `$executeRaw`. Give `Prisma.raw` only constants from the code.
- Bound every list, and order it by a unique last column such as `id`. To page, seek from a cursor and fetch `limit + 1` rows.
- Keep model calls, email, and realtime publishing outside the transaction, and run them after it commits.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.
