# AGENTS.md

Guidance for AI coding agents working in this repository.

## Overview

`shortlink` is a Better-T-Stack TypeScript monorepo (pnpm workspaces + Turborepo): a Next.js web app with tRPC, Better-Auth, Drizzle ORM on SQLite/libSQL, and a shared shadcn/ui package. Currently it contains the starter scaffolding (auth, dashboard, login); URL-shortening features are not yet built.

## Layout

- `apps/web` – Next.js app (port 3001). `src/app` routes (incl. `api/auth/[...all]` and `api/trpc/[trpc]`), `src/components`, `src/services.ts` (creates `db` and `auth` from env), `src/context.ts`, `src/utils/trpc.ts`, `src/lib/auth-client.ts`.
- `packages/api` – tRPC setup (`src/index.ts` defines `router`, `publicProcedure`, `protectedProcedure`) and routers (`src/routers/index.ts`).
- `packages/auth` – Better-Auth factory `createAuth(env, db)`.
- `packages/db` – Drizzle `createDb`, schema (`src/schema/`), relations, drizzle config, migrations.
- `packages/ui` – shared shadcn/ui primitives and global styles; import as `@shortlink/ui/components/<name>`.
- `packages/config` – shared tsconfig base.

## Commands (run from repo root, use pnpm)

- `pnpm install` – install (postinstall runs `varlock codegen`)
- `pnpm run dev` / `dev:web` – dev server at http://localhost:3001
- `pnpm run build` – build all
- `pnpm run check-types` – `tsc --noEmit` across packages (the main validation; there is no test or lint script configured)
- `pnpm run db:push | db:generate | db:migrate | db:studio` – Drizzle workflows
- `pnpm run env:generate` – regenerate env types after editing a `.env.schema`
- `pnpm run auth:generate` – regenerate `packages/db/src/schema/auth.ts` from the Better-Auth config; review the diff afterward
- `pnpm run docker:build | docker:up | docker:down | docker:logs` – Docker Compose (uses `./.data/local.db`; run `db:push` first)

## Conventions

- **Next.js is a newer version with breaking changes.** Read `apps/web/AGENTS.md` and the docs in `node_modules/next/dist/docs/` before writing Next.js code.
- **Environment** is managed with Varlock. Schemas live in `apps/web/.env.schema` and `packages/db/.env.schema`; generated `src/env*.ts` files are produced by codegen. Never commit secrets or `.env` files. Required vars: `BETTER_AUTH_SECRET` (≥32 chars), `BETTER_AUTH_URL`, `DATABASE_URL`.
- Shared packages receive config/clients from the app (dependency injection); don't read env directly inside `packages/*`.
- Protected API endpoints use `protectedProcedure`; session comes from the tRPC context.
- Add shared UI components with `npx shadcn@latest add <name> -c packages/ui`; app-specific blocks via shadcn CLI from `apps/web`.
- Workspace packages are named `@shortlink/*`; use `workspace:*` and `catalog:` versions (see `pnpm-workspace.yaml`).
- Keep changes minimal and type-safe; run `pnpm run check-types` before finishing.
