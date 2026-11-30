# AGENTS.md

Guidance for AI coding agents working in this repo. See also [apps/web/AGENTS.md](apps/web/AGENTS.md) — **the Next.js version here has breaking changes**; read the relevant guide in `apps/web/node_modules/next/dist/docs/` before writing Next.js code.

## Overview

`shortlink` is a pnpm + Turborepo TypeScript monorepo scaffolded with Better-T-Stack (metadata in `bts.jsonc`). Stack: Next.js (App Router, React 19, React Compiler, `typedRoutes`, `output: "standalone"`), tRPC 11, Better Auth (email/password), Drizzle ORM on SQLite/libSQL, Tailwind 4 + shadcn/ui (base-ui), Varlock for env management. The backend runs inside Next.js route handlers (no separate server).

## Layout

| Path              | Package             | Purpose                                                                                                                            |
| ----------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`        | `web`               | Next.js app (port 3001). Pages in `src/app`, app components in `src/components`, wiring in `src/services.ts` and `src/context.ts`  |
| `packages/api`    | `@shortlink/api`    | tRPC init (`publicProcedure`, `protectedProcedure`), `Context` type, routers in `src/routers/` (`appRouter` in `routers/index.ts`) |
| `packages/auth`   | `@shortlink/auth`   | `createAuth(env, db)` factory (Better Auth + Drizzle adapter + `nextCookies`) and `Session` type                                   |
| `packages/db`     | `@shortlink/db`     | `createDb(env)` factory, Drizzle schema in `src/schema/`, `relations.ts`, drizzle-kit config, migrations in `src/migrations/`      |
| `packages/ui`     | `@shortlink/ui`     | Shared shadcn primitives (`src/components`), `lib/utils`, global styles `src/styles/globals.css`                                   |
| `packages/config` | `@shortlink/config` | Shared `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, `noUnusedLocals/Parameters`, `verbatimModuleSyntax`)              |

Workspace packages export TypeScript source directly (`"./*": "./src/*.ts"`); there is no build step for them.

## Architecture conventions

- **Dependency injection, not globals.** `db` and `auth` packages export factories that take config/clients. They must not read `process.env` themselves. The only place they are instantiated is `apps/web/src/services.ts`, using `ENV` from `src/env.server.ts`.
- **tRPC flow:** `apps/web/src/app/api/trpc/[trpc]/route.ts` → `createContext` (`apps/web/src/context.ts`, resolves the Better Auth session from request headers) → `appRouter` in `@shortlink/api`. Add new procedures in `packages/api/src/routers/`, use `protectedProcedure` for authenticated endpoints. Client side: `apps/web/src/utils/trpc.ts` (`useTRPC`, `TRPCProvider`, TanStack Query).
- **Auth:** server handler at `apps/web/src/app/api/auth/[...all]/route.ts`; browser client in `apps/web/src/lib/auth-client.ts`. `packages/db/src/schema/auth.ts` is **generated** by Better Auth — don't hand-edit; run `pnpm run auth:generate` after changing auth plugins/options, then migrate.
- **Env vars:** managed by Varlock via `.env.schema` files (`apps/web/.env.schema` is the source; `packages/db/.env.schema` imports from it). `src/env.ts` is generated (`pnpm run env:generate`, also runs on `postinstall`) — don't edit it. Import `ENV` from the app's `env.server.ts`. Bun env auto-loading is disabled (`bunfig.toml`). Required vars: `BETTER_AUTH_URL`, `DATABASE_URL`. `BETTER_AUTH_SECRET` (≥32 chars) is optional: when unset, `apps/web/src/lib/auth-secret.ts` creates one in an `auth-secret` file (mode 0600) next to the local database on first launch and reuses it afterwards (like sheafly's `secret.key`); it is published via temp file + hard link so concurrent starts never read a partial secret, and `auth-secret` is git- and docker-ignored. Commit schemas, never `.env*` files or secrets. When adding a var, also consider `turbo.json` `globalEnv`.
- **UI:** shared primitives belong in `packages/ui` and are imported as `@shortlink/ui/components/<name>` (also `/lib/*`, `/hooks/*`, `globals.css`). App-specific components go in `apps/web/src/components` (alias `@/`). Add shared shadcn components from the repo root with `npx shadcn@latest add <names> -c packages/ui`; app-specific blocks from `apps/web`.
- **TypeScript:** use `import type` for type-only imports (`verbatimModuleSyntax`). Versions of shared deps are pinned in the `catalog:` section of `pnpm-workspace.yaml` — use `catalog:` in package.json for those.

## URL shortener domain

- **Purpose:** private URL shortener with an admin dashboard and per-link scan analytics. `/dashboard` lists links and has an analytics section with a link picker (All links overview, or one link with its QR code); `/dashboard/links/[id]` is the full-page version. Both render `LinkAnalytics` / `StatsPanel`.
- **Single admin:** the first account to sign up is the admin. `databaseHooks.user.create.before` in `packages/auth/src/index.ts` rejects every later sign-up, and the custom migration `packages/db/src/migrations/*_single-admin` adds a `user_single_admin` SQLite trigger so concurrent sign-ups cannot both succeed (an `after` hook turns the trigger's failure into the same 403). Databases created with `db:push` lack the trigger; the `signupOpen` tRPC query drives `/login` (sign-up form only while no user exists). Any signed-in user is the admin, so all link/stat procedures use `protectedProcedure`.
- **Schema:** `packages/db/src/schema/links.ts` (`link`, `click`). Schema changes are applied with drizzle-kit (see Commands).
- **Locking:** `link.locked` is permanent. `links.lock` is the only way to set it, `links.update` does not accept it, and `links.delete` rejects locked links with FORBIDDEN. `links.delete` puts the unlocked check in the DELETE itself (no check-then-delete race). Migrations `*_link-lock-triggers` and `*_link-lock-rowid-guards` add triggers that abort deleting a locked link, changing `locked` away from 1 (including NULL), and any INSERT/UPDATE (including `OR REPLACE`, which skips delete triggers) that would collide with a locked link's id, slug or rowid, so the rule holds for any code path. A locked row may never have rowid -1 (it is what `NEW.rowid` reads as in a BEFORE INSERT trigger for auto-assigned rowids), enforced by AFTER triggers. **Released migrations are never edited**: `packages/db/test/migrations.test.ts` pins the SHA-256 of each released migration and upgrades a database built from them, so fixes ship as new migrations; when a release ships new migrations, add their checksums to the growing `RELEASED` registry in that test. The `RELEASE_1_1_0` list (the upgrade fixture) is fixed and must not change; a later release that needs an upgrade test gets its own list. Other edits (destination, title, enabled) stay allowed. Databases created with `db:push` lack the triggers.
- **Redirect:** `apps/web/src/app/[slug]/route.ts` looks up an enabled link, 307-redirects with `no-store`, and records the click via `after()` using `recordClick` from `packages/api/src/redirect.ts`. HEAD requests and prefetches are not counted. Static routes (`/login`, `/dashboard`, `/api`) win over `[slug]`; keep `RESERVED_SLUGS` in `packages/api/src/slugs.ts` in sync when adding top-level routes.
- **Analytics:** device type/OS/browser come from Next's `userAgent()` (`bot`, `mobile`, `tablet`, `desktop`, `other`). A "new" visitor (decided atomically inside the click insert) is one whose first-party `sl_vid` cookie has no earlier click on that link (`click.isNewVisitor`); `click.visitorId` allows unique counts. Aggregations live in `packages/api/src/stats.ts`; the client sends its IANA `timeZone` and `timezone.ts` buckets scans by local calendar day using each date's own UTC offset (DST-safe). Slug uniqueness is enforced by the unique index, with conflicts at insert/update turned into `CONFLICT` (generated slugs retry).
- **Geo:** `apps/web/src/lib/geo.ts` resolves country/region/city offline with `geoip-lite` (lazy-loaded, listed in `serverExternalPackages`) from `cf-connecting-ip` / `x-forwarded-for` / `x-real-ip`; only the result is stored, never the IP. Empty locally and behind proxies that don't forward the client IP. The DB is bundled with the package and goes stale until the package is updated.
- **QR codes:** generated client-side with `qrcode` in `apps/web/src/app/dashboard/qr-code-card.tsx` (PNG/SVG download) from the short URL; no QR data is stored.

## Commands (run from repo root; package manager is pnpm)

```bash
pnpm install              # also runs varlock codegen (postinstall)
pnpm run dev              # all apps via turbo; web at http://localhost:3001
pnpm run dev:web          # web only
pnpm run build            # turbo build
pnpm run check-types      # tsc --noEmit across packages (the main correctness check)
pnpm run env:generate     # regenerate src/env.ts after .env.schema changes
pnpm run auth:generate    # regenerate packages/db/src/schema/auth.ts
pnpm run db:push          # push schema to SQLite (dev; creates the DB file). Turbo refuses interactive tasks without a TTY; non-interactively run `pnpm exec drizzle-kit push --force` in packages/db
pnpm run db:generate      # generate migration SQL
pnpm run db:migrate       # apply migrations
pnpm run db:studio        # Drizzle Studio
pnpm run test            # vitest unit/integration tests (test:coverage adds coverage thresholds)
pnpm run test:e2e        # builds, then runs Playwright (API + browser projects); needs `pnpm --filter web exec playwright install chromium` once
pnpm run format          # prettier --write . (CI runs format:check)
pnpm run docker:up        # build + start the compose stack (docker:build/logs/down also exist)
```

There is no linter. Validate with `pnpm run format:check`, `pnpm run check-types`, `pnpm run test`, and for UI/route changes `pnpm run test:e2e` (CI runs all of these).

## Local setup notes

- Create `apps/web/.env` with `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL=http://localhost:3001`, and `DATABASE_URL` (a libSQL URL such as `file:<path>/local.db`; the compose stack uses `./.data/local.db`), then run `pnpm run db:push`.
- Docker: `docker-compose.yml` bind-mounts `./.data` to `/data` and overrides `DATABASE_URL=file:/data/local.db`. `apps/web/Dockerfile` is a multi-stage Node image; the runner resolves env at boot via `varlock/auto-load`, so `node_modules` and `.env.schema` are copied in. The image applies the committed migrations on startup (`apps/web/src/instrumentation.ts` → `instrumentation.node.ts`, production only) and its entrypoint (`apps/web/docker-entrypoint.sh`, same as sheafly's) fixes `/data` ownership and drops to `PUID`/`PGID` with `su-exec`. The image is `node:26-alpine` in both stages so native binaries (libsql) match. A DB created with `db:push` has no migration history, so point Docker at a fresh `.data` folder.
- Run standalone Node/Bun scripts that use Varlock from the owning app directory so its schema and env files load.

## Testing

- **Unit/integration (vitest, root `vitest.config.ts`):** tests live in `packages/*/test/` and `apps/web/test/` (`*.test.ts[x]`). Database tests use `createTestDb()` from `@shortlink/db/testing` (a temp SQLite file with the real migrations applied). Component tests opt into jsdom with `// @vitest-environment jsdom`. Coverage only counts logic that unit tests target (api, auth, `apps/web/src/lib`, the `[slug]` route, chart helpers) with thresholds; pages and interactive components are covered by Playwright.
- **E2E (Playwright, `apps/web/playwright.config.ts`):** runs against a production build (`next start`) on two isolated servers with fresh databases (`.data/e2e-api` on :3100, `.data/e2e-ui` on :3101). `e2e/api/` is HTTP-level (auth lock, redirects, analytics, geo via `X-Forwarded-For`); `e2e/ui/` drives the dashboard in Chromium (sign-up, links, analytics, QR download). Both suites are serial and depend on the first sign-up becoming the admin. A local `apps/web/.env` with `BETTER_AUTH_SECRET` makes the auth-secret test skip.
- When adding UI that e2e selects on, keep accessible names stable (button/label text, `aria-label`).

## Schema changes, CI and releases

- **Migrations:** after editing `packages/db/src/schema/links.ts` (or regenerating `auth.ts`), run `pnpm exec drizzle-kit generate` in `packages/db` and commit `src/migrations/`. CI fails if the schema and migrations drift. Dev databases can still use `db:push`.
- **Commits:** Conventional Commits, enforced by commitlint (husky `commit-msg` hook and a PR check). `feat` = minor, `fix`/`perf` = patch, `!` or a `BREAKING CHANGE` footer = major.
- **CI** (`.github/workflows/ci.yml`): commitlint (PRs), `format:check` + `check-types` + migration drift check, unit tests with coverage, Playwright e2e (report uploaded as an artifact), `pnpm run build` + Docker image build (not pushed), then on `main` semantic-release creates a **draft** GitHub release, updates `CHANGELOG.md`, and stamps the version into `package.json` and `apps/web/package.json` via `scripts/set-version.mjs`. Needs the `RELEASE_DEPLOY_KEY` repository secret.
- **Publish** (`.github/workflows/publish.yml`): publishing the draft release builds the multi-arch image and pushes `ghcr.io/alexswensen/shortlink` (version, major.minor, major, latest). No Docker Hub.
- **Unraid:** the container template (`templates/shortlink.xml`) and Community Applications profile live in [AlexSwensen/unraid-community-apps](https://github.com/AlexSwensen/unraid-community-apps), not in this repo. When a change adds, renames or removes an env var, port, or the `/data` path, update the template there in the same change set. The template icon is served from this repo at `apps/web/public/icon-512.png`, so don't move or rename that file.

## Gotchas

- `local.db*`, `.env*`, `.next`, `.turbo`, and `node_modules` are git-ignored.
- `pnpm-workspace.yaml` overrides `@next/env` with `@varlock/nextjs-integration` — don't remove it.
- `next.config.ts` wraps the config with `varlockNextConfigPlugin`; keep it as the outer wrapper.
