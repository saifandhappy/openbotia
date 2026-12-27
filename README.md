# OpenBotia

OpenBotia is a self-hostable Discord bot platform in development. A shared catalog defines commands and settings for the bot, API and dashboard. Some modules still need Discord, storage or provider integrations. The project is released under the MIT License (see [LICENSE](LICENSE)).

## Current status and known stubs

The workspace compiles 70 modules. The catalog in `packages/catalog/src/index.ts` and the migration discovery in `packages/db/src/migrations.ts` intentionally skip two alternate implementations: `modules/administration/setup-onboarding` (the catalog uses `setup`) and `modules/branding/persona` (the catalog uses `customization`). Both skipped modules remain in the tree and are still compiled by the root `tsconfig.json`.

Several runtime pieces are still placeholders:

- `apps/api/src/runtime.ts` wires `Unavailable*` services for tickets, giveaways, setup, leaderboards and API keys. Session storage, OAuth flow storage, the token vault and guild authorization also stay unavailable until the matching configuration is present. Settings can use PostgreSQL when `DATABASE_URL` is set.
- `apps/media` defines the worker, queue and object-store contracts. No production `SandboxedMediaAdapter` is configured.
- `packages/ai` provides provider-neutral primitives and `MissingAiProvider`. No provider adapter is included, so AI features fail with `AiNotConfiguredError` until an operator supplies a configured provider.
- `apps/jobs` currently registers only the `foundation.health-probe` job.

Docker Compose currently starts PostgreSQL, Redis, `migrate`, `bot` and `jobs`. The API and web app are previewed with the local commands below.

## Check a fresh checkout

Use Node.js 24 or newer and pnpm 12.30.1. From the repository root, run these commands to install dependencies, compile the workspace and run the checks. You can leave Discord credentials unset. The database tests run in memory.

```sh
npx --yes pnpm@12.30.1 install --frozen-lockfile
npx --yes pnpm@12.30.1 check
```

If the pinned pnpm version is on your path, you can use `pnpm` directly in all examples.

## Run the bot and job worker

With Docker Compose v2 installed, copy [.env.example](.env.example) to `.env` in the repository root. Set a unique, URL-safe PostgreSQL password before the first start. Leave the Discord token blank for a local health check.

```sh
docker compose up --build -d
docker compose ps
```

Compose starts PostgreSQL and Redis, runs migrations, then starts both workers. Check [bot readiness](http://localhost:8080/readyz) and [job readiness](http://localhost:8081/readyz). A successful migration container exits with code 0. Use `docker compose logs migrate bot jobs` to investigate startup and `docker compose down` to stop the stack.

To connect to Discord, set `DISCORD_APPLICATION_ID` and `DISCORD_TOKEN` for the same application, enable its Message Content intent, and run `docker compose up -d` again. Try `,ping` or `/info ping` on a test server.

## Preview the web app

After the initial build, run `pnpm dev:api` in one terminal. In a second terminal, set `NEXT_PUBLIC_API_URL` to `http://127.0.0.1:4000` and run `pnpm dev:web`. Open [Commands](http://127.0.0.1:3000/commands) to browse the catalog without a database or a Discord account.

## Where to work

Each [module](modules/) lives in `modules/<category>/<name>/`. Import it as `@openbotia/<name>`. For example, [anti-raid](modules/security/antiraid/) is `@openbotia/antiraid`.

| Task                                        | Start here                                                                                                                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Find a command or setting                   | [Module catalog](packages/catalog/src/index.ts) · [module implementations](modules/)                                                                                                             |
| Trace a command from Discord to its handler | [Bot](apps/bot/src/index.ts) → [Discord runtime](packages/discord/src/runtime.ts) → [command registry](packages/core/src/command-registry.ts) → [module](modules/utilities/info/src/manifest.ts) |
| Change storage or background work           | [Database](packages/db/) · [job worker](apps/jobs/) · [media processing](apps/media/)                                                                                                            |
| Change the dashboard or public API          | [Web app](apps/web/src/app/) · [API routes](apps/api/src/routes/) · [SDK](packages/sdk/) · [web schemas](packages/web/)                                                                          |
| Test one category or module                 | `pnpm test modules/security` or `pnpm test modules/security/antiraid`                                                                                                                            |
| Deploy or test a release                    | [Compose](deploy/compose.yaml) · [Helm](deploy/helm/openbotia/README.md) · [load tests](tools/load/README.md)                                                                                    |

## License

OpenBotia is released under the [MIT License](LICENSE).
