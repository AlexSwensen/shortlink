# shortlink

This project was created with [Better-T-Stack](https://github.com/AmanVarshney01/create-better-t-stack), a modern TypeScript stack that combines Next.js, Self, TRPC, and more.

## Features

- **TypeScript** - For type safety and improved developer experience
- **Next.js** - Full-stack React framework
- **TailwindCSS** - Utility-first CSS for rapid UI development
- **Shared UI package** - shadcn/ui primitives live in `packages/ui`
- **tRPC** - End-to-end type-safe APIs
- **Drizzle** - TypeScript-first ORM
- **SQLite/Turso** - Database engine
- **Authentication** - Better-Auth
- **Turborepo** - Optimized monorepo build system

## Getting Started

First, install the dependencies:

```bash
pnpm install
```

## Database Setup

This project uses SQLite with Drizzle ORM.

1. SQLite stores data in a local file, so no database server is needed. Applying the schema creates the file `DATABASE_URL` points to.

2. Update your `.env` file in the `apps/web` directory with the appropriate connection details if needed.

3. Apply the schema to your database:

```bash
pnpm run db:push
```

Then, run the development server:

```bash
pnpm run dev
```

Open [http://localhost:3001](http://localhost:3001) in your browser to see the fullstack application.

## UI Customization

React web apps in this stack share shadcn/ui primitives through `packages/ui`.

- Change design tokens and global styles in `packages/ui/src/styles/globals.css`
- Update shared primitives in `packages/ui/src/components/*`
- Adjust shadcn aliases or style config in `packages/ui/components.json` and `apps/web/components.json`

### Add more shared components

Run this from the project root to add more primitives to the shared UI package:

```bash
npx shadcn@latest add accordion dialog popover sheet table -c packages/ui
```

Import shared components like this:

```tsx
import { Button } from "@shortlink/ui/components/button";
```

### Add app-specific blocks

If you want to add app-specific blocks instead of shared primitives, run the shadcn CLI from `apps/web`.

## Environment Configuration

Each app owns its environment schema in `.env.schema`. Varlock generates `src/env.ts` during installation; run `pnpm run env:generate` after changing a schema. Commit schemas, and keep secrets in ignored env files or your deployment platform.

Import the generated `ENV` accessor in application code. Shared database and auth packages receive configuration or initialized clients from the application. See [Varlock's monorepo guide](https://varlock.dev/guides/monorepos/).

Bun's automatic env loading is disabled in `bunfig.toml`; the framework integration or server bootstrap loads Varlock. Node deployments must include Varlock and its dependencies alongside the app schema.

Run standalone Node/Bun tools that use Varlock from the owning app directory so they load that app's schema and env files. `env:generate` only generates TypeScript files; it does not initialize environment values in a subsequent command.

## Locking links

Use the lock button on a link in the dashboard to lock it. **Locking is permanent: a locked link can never be unlocked or deleted** (this is enforced by the database, not just the UI). It's meant for links you've printed or published, such as QR codes. A locked link can still be disabled or have its destination changed.

## Testing

```bash
pnpm run test            # unit and integration tests (vitest)
pnpm run test:coverage   # same, with coverage thresholds
pnpm --filter web exec playwright install chromium   # once
pnpm run test:e2e        # production build + Playwright API and browser tests
```

The Playwright suites start their own production servers on ports 3100 and 3101 with fresh databases in `.data/e2e-*`, so they don't touch your dev database.

## Deployment

### Docker Compose

- Target: web + server
- Config: `docker-compose.yml` (app Dockerfiles live in `apps/*/Dockerfile`)
- Build images: pnpm run docker:build
- Start: pnpm run docker:up
- Logs: pnpm run docker:logs
- Stop: pnpm run docker:down

Environment variables are read from each app's `.env` file (baked into web builds for public variables) and overridden in `docker-compose.yml` for container networking.

Docker Compose uses the local `./.data/local.db` file. The container applies the committed database migrations on startup, so start with an empty `.data` folder (a database created with `db:push` has no migration history).

### Unraid

Shortlink ships an Unraid container template, so you can install it from the Docker tab without writing any config by hand. The image is published to `ghcr.io/alexswensen/shortlink` when a release is published.

**Install**

1. Open the Unraid web terminal (or SSH in) and download the template:

   ```bash
   wget -O /boot/config/plugins/dockerMan/templates-user/shortlink.xml \
     https://raw.githubusercontent.com/AlexSwensen/unraid-community-apps/main/templates/shortlink.xml
   ```

   The template is maintained in [AlexSwensen/unraid-community-apps](https://github.com/AlexSwensen/unraid-community-apps). If Shortlink is listed in Community Applications, you can skip this and install it from the **Apps** tab instead.

2. Go to the **Docker** tab, click **Add Container**, and choose **shortlink** from the **Template** dropdown.
3. Review the settings:

   | Setting         | What to enter                                                                                                                                                                      |
   | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | **Web UI port** | Host port for the app (default `3001`).                                                                                                                                            |
   | **Data**        | Folder for the SQLite database and generated secret (default `/mnt/user/appdata/shortlink`). Back this folder up.                                                                  |
   | **Public URL**  | The exact address you open the app at, including `http://` or `https://` and the port, e.g. `http://192.168.1.10:3001` or `https://link.example.com`. Sign-in fails if it differs. |
   | **Auth secret** | Optional (advanced). Leave empty and a secret is generated and saved in the data folder on first start.                                                                            |
   | **PUID / PGID** | Owner of the data folder (advanced). The defaults `99` / `100` are Unraid's `nobody:users`.                                                                                        |

4. Click **Apply**. Unraid pulls the image and starts the container; the database is created automatically.
5. Click the container's icon and choose **WebUI**, then open **Sign In** and create your account. **The first account becomes the admin and every later sign-up is disabled.**

**Reverse proxy and HTTPS**

Put a reverse proxy (Nginx Proxy Manager, SWAG, Traefik, Cloudflare Tunnel, ...) in front of the container to serve it over HTTPS on your own domain. Then set **Public URL** to the HTTPS address (e.g. `https://link.example.com`) and edit the container to apply it. Have the proxy forward the visitor's IP in the `X-Forwarded-For` header (and `X-Forwarded-Proto`); without it, scans are still counted but have no country, region or city.

**Updating**

On the **Docker** tab, click **Check for Updates** and then **apply update** next to Shortlink (or **Force update** from the container's menu). Database migrations run automatically when the new container starts, and your data folder is kept.

**Troubleshooting**

- _Can't sign in_: **Public URL** must match the address in your browser exactly (scheme, host and port). Edit the container and correct it.
- _Container can't write to the data folder_: check **PUID**/**PGID**; on Unraid they should normally stay `99`/`100`.
- _Image can't be pulled_: the `ghcr.io/alexswensen/shortlink` package must be public (see Releases below).

### Short link and QR code addresses

Short links and QR codes use the address of the page you're viewing the dashboard from (the browser's current origin). If you open the dashboard at `https://link.example.com`, links and QR codes are generated as `https://link.example.com/<slug>`; if you open it at `http://192.168.1.10:3001`, they use that address instead. So manage your links through the same public address you want printed in QR codes. **Public URL** (`BETTER_AUTH_URL`) is only used for sign-in and doesn't change the generated links.

### Releases

Commits follow [Conventional Commits](https://www.conventionalcommits.org/). On every push to `main`, CI runs semantic-release, which updates `CHANGELOG.md` and drafts a GitHub release. Publishing the draft builds and pushes `ghcr.io/alexswensen/shortlink` with the version tags. The release job needs a `RELEASE_DEPLOY_KEY` repository secret (a deploy key with write access). After the first image is published, open the package's settings on GitHub and set its visibility to **public** so Unraid can pull it without credentials.

For more details, see the guide on [Deploying with Docker Compose](https://www.better-t-stack.dev/docs/guides/docker).

## Project Structure

```
shortlink/
├── apps/
│   └── web/         # Fullstack application (Next.js)
├── packages/
│   ├── ui/          # Shared shadcn/ui components and styles
│   ├── api/         # API layer / business logic
│   ├── auth/        # Authentication configuration & logic
│   └── db/          # Database schema & queries
```

## Available Scripts

- `pnpm run dev`: Start all applications in development mode
- `pnpm run build`: Build all applications
- `pnpm run dev:web`: Start only the web application
- `pnpm run check-types`: Check TypeScript types across all apps
- `pnpm run db:push`: Push schema changes to database
- `pnpm run db:generate`: Generate database client/types
- `pnpm run db:migrate`: Run database migrations
- `pnpm run db:studio`: Open database studio UI
- `pnpm run docker:build`: Build the Docker Compose images
- `pnpm run docker:up`: Build and start the Docker Compose stack
- `pnpm run docker:logs`: Tail logs from the Docker Compose stack
- `pnpm run docker:down`: Stop the Docker Compose stack

## Better Auth Schema Generation

After changing auth plugins or schema options, run `pnpm run auth:generate` from the project root. The script runs the Better Auth CLI through `varlock run` from the owning app directory, loading the auth instance from `src/services.ts`. Review the schema changes, then use your ORM's migration workflow to apply them.

## License

[MIT](./LICENSE) © 2026 Alexander Swensen
