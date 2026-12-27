# Contributing to OpenBotia

Thanks for your interest in OpenBotia. Contributions of all sizes are welcome: bug reports, fixes, new modules, documentation and tests. Please read this guide and our [Code of Conduct](CODE_OF_CONDUCT.md) before you start, and report security issues privately as described in [SECURITY.md](SECURITY.md).

## Development setup

OpenBotia requires Node.js 24 or newer and pnpm 12.30.1. The pnpm version is pinned in `packageManager` in [package.json](package.json); if it is not on your `PATH`, run it through `npx`:

```sh
npx --yes pnpm@12.30.1 install --frozen-lockfile
npx --yes pnpm@12.30.1 check
```

If the pinned pnpm version is on your `PATH`, you can use `pnpm` directly:

```sh
pnpm install --frozen-lockfile
pnpm check
```

Dependencies are pinned to exact versions (`saveExact: true`) and peer dependencies are strict (`strictPeerDependencies: true`) in [pnpm-workspace.yaml](pnpm-workspace.yaml). Do not edit `pnpm-lock.yaml` by hand; change dependencies with pnpm and commit the updated lockfile.

You can leave Discord credentials unset for local development. Database tests run in memory with PGlite. To run the bot and job worker with Docker Compose or preview the web app, follow [README.md](README.md).

### Common commands

| Command                                                         | Purpose                                                                              |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `pnpm check`                                                    | Runs `format:check`, `lint`, `typecheck`, `typecheck:tests` and `test:all`.          |
| `pnpm format` / `pnpm format:check`                             | Formats the repository with Prettier / checks formatting.                            |
| `pnpm lint`                                                     | Runs ESLint.                                                                         |
| `pnpm typecheck`                                                | Builds and type-checks the workspace with `tsc -b`.                                  |
| `pnpm typecheck:tests`                                          | Type-checks test files with `tsconfig.tests.json`.                                   |
| `pnpm test`                                                     | Runs Vitest; pass a path to narrow it, for example `pnpm test modules/security`.     |
| `pnpm test:watch`                                               | Runs Vitest in watch mode.                                                           |
| `pnpm test:all`                                                 | Runs `pnpm test` and `pnpm test:node-tools`.                                         |
| `pnpm test:node-tools`                                          | Runs the Node test runner suites for `tools/`, the load harness and the Helm assets. |
| `pnpm build` / `pnpm build:all`                                 | Builds the workspace / builds the workspace and the web app.                         |
| `pnpm dev:api`, `pnpm dev:bot`, `pnpm dev:jobs`, `pnpm dev:web` | Builds and starts the API, bot or job worker, or starts the Next.js dev server.      |
| `pnpm db:migrate`                                               | Builds `@openbotia/db` and runs migrations against `DATABASE_URL`.                   |
| `pnpm helm:test`                                                | Runs the Helm chart asset tests.                                                     |
| `pnpm load:smoke`                                               | Runs the load harness smoke profile.                                                 |

## Repository layout

OpenBotia is a pnpm workspace ([pnpm-workspace.yaml](pnpm-workspace.yaml)) with these top-level areas:

- `apps/` — runnable applications:
  - `apps/api` — Fastify API and dashboard backend (`@openbotia/api`).
  - `apps/bot` — Discord bot worker (`@openbotia/bot`).
  - `apps/jobs` — BullMQ job worker (`@openbotia/jobs`).
  - `apps/media` — media worker, queue and object-store contracts (`@openbotia/media`).
  - `apps/web` — Next.js web dashboard (`@openbotia/web-app`).
- `packages/` — shared libraries:
  - `packages/core` — module manifest types, command registry, settings registry, jobs, permissions and other primitives.
  - `packages/catalog` — registers every module manifest in [packages/catalog/src/index.ts](packages/catalog/src/index.ts).
  - `packages/db` — PostgreSQL access, stores and the migration runner ([packages/db/src/migrations.ts](packages/db/src/migrations.ts)).
  - `packages/discord`, `packages/i18n`, `packages/sdk`, `packages/web`, `packages/ai`, `packages/cluster`, `packages/scripting`, `packages/testkit` — Discord runtime, localization, SDK, web schemas, AI primitives, sharding and rollout, scripting and test helpers.
- `modules/<category>/<name>/` — feature modules grouped by category (`administration`, `ai`, `analytics`, `automation`, `branding`, `community`, `engagement`, `media`, `messaging`, `roles`, `security`, `utilities`). Each module is a workspace package named `@openbotia/<name>`; for example, [modules/security/antiraid](modules/security/antiraid) is `@openbotia/antiraid`.
- `deploy/` — Dockerfile, Compose stack ([deploy/compose.yaml](deploy/compose.yaml)) and Helm chart ([deploy/helm/openbotia/README.md](deploy/helm/openbotia/README.md)).
- `tools/` — repository tests and the load harness ([tools/load/README.md](tools/load/README.md)).
- `.github/workflows/ci.yml` — continuous integration.

## Adding or changing a module

Each module lives in `modules/<category>/<name>/` and is imported as `@openbotia/<name>`. A typical module looks like this:

```text
modules/<category>/<name>/
  package.json          # @openbotia/<name>, ESM, build/typecheck/test scripts
  tsconfig.json         # extends ../../../tsconfig.base.json, composite build
  migrations/           # optional SQL migrations, e.g. 0001_<name>.sql
  src/
    index.ts            # public exports
    manifest.ts         # <name>Manifest: ModuleManifest
    service.ts          # optional service and adapter/store interfaces
  test/
    *.test.ts           # Vitest tests
```

### 1. Package and TypeScript project

- Name the package `@openbotia/<name>`, matching the directory name, and keep it `"private": true` with `"type": "module"`.
- Export the public surface from `src/index.ts` with `exports` pointing at `./dist/index.js` and `./dist/index.d.ts`, like [modules/utilities/info/package.json](modules/utilities/info/package.json).
- Extend `../../../tsconfig.base.json` in `tsconfig.json` with `composite: true`, `rootDir: "src"`, `outDir: "dist"` and project references to the workspace packages you import, like [modules/security/antiraid/tsconfig.json](modules/security/antiraid/tsconfig.json).
- Use relative imports with `.js` extensions (`import { infoManifest } from "./manifest.js"`), as required by `NodeNext` module resolution.
- Add a `test` script such as `"test": "vitest run test"` if you want to run the module's tests on their own; the root `pnpm test` picks up every `**/*.test.ts` file anyway.

### 2. Manifest

The manifest is the single source of truth for the module's commands, settings, events, jobs and data declarations. Export a `ModuleManifest` from `src/manifest.ts` and re-export it from `src/index.ts`:

- `id` must be unique and match the package name (`@openbotia/<id>`).
- `name` and `description` use localized text (`{ key, fallback }`).
- Declare `commands` (prefix and slash paths, arguments, permissions, cooldowns, handlers), `settings` (Zod `schema`, `defaultValue`, `label`, `help`, scope and permission), `events`, `jobs`, `collections`, `entitlements`, `data`, `intents`, `permissions` and `retention` as needed. See [packages/core/src/manifest.ts](packages/core/src/manifest.ts) for the full `ModuleManifest` shape and [modules/utilities/info/src/manifest.ts](modules/utilities/info/src/manifest.ts) for a small example.
- Namespace setting keys with the module id, for example `info.prefix` or `starboard.threshold`. Setting keys are stored in the database, so keep existing keys stable when you change a module.
- Command paths must be unique across the catalog. A root command cannot share its name with a command group, and the generated slash tree must stay within Discord's 100-root-command limit; [packages/catalog/test/catalog.test.ts](packages/catalog/test/catalog.test.ts) enforces both.

### 3. Service

Modules that need state or integrations keep their logic in `src/service.ts` behind small interfaces so they can be tested without Discord or PostgreSQL:

- Define the service class and its adapter/store interfaces in `src/service.ts`, for example [modules/community/starboard/src/service.ts](modules/community/starboard/src/service.ts).
- Export a service token constant from the manifest (for example `STARBOARD_SERVICE = "starboard.service"`) and resolve it from `context.services[TOKEN]` in command and event handlers, throwing a clear error when it is missing.
- Provide an in-memory store or adapter in the module for tests (for example `MemoryStarboardStore`).
- Wire the real service in the runtime that owns it (`apps/api/src/runtime.ts`, `apps/bot/src/index.ts` or `apps/jobs/src/index.ts`) when the integration is ready. Until then, keep the manifest and service usable with in-memory adapters.

### 4. Migrations

Modules that own tables keep their SQL in `migrations/`:

- Name files `0001_descriptive_name.sql` using lowercase letters, digits, underscores and hyphens (`\d{4}_[a-z0-9][a-z0-9_-]*\.sql`). The runner rejects other names.
- [packages/db/src/migrations.ts](packages/db/src/migrations.ts) discovers `migrations/` directories in `modules/*/*/` and `packages/*/` automatically. Each file is recorded in `schema_migrations` as `<module-directory-name>/<filename>`, for example `antiraid/0001_antiraid.sql`.
- Never edit a migration that has been applied: the runner stores a checksum and fails if the SQL changes. Add a new numbered migration instead.
- Migrations run inside a transaction and should be safe to re-run where possible (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`). See [modules/security/antiraid/migrations/0001_antiraid.sql](modules/security/antiraid/migrations/0001_antiraid.sql).
- Declare the tables you create in the manifest's `data` array with their purpose, retention and `onGuildDelete`/`onUserDelete` behavior.
- The catalog and migration discovery intentionally skip `modules/administration/setup-onboarding` and `modules/branding/persona`; do not copy that pattern for new modules.

### 5. Tests

- Put Vitest tests in the module's `test/` directory as `*.test.ts` files, importing from `../src/index.js`.
- Cover the manifest (prefix and slash registration, help output, settings defaults and validation) and the service behavior with in-memory adapters. See [modules/utilities/info/test/manifest.test.ts](modules/utilities/info/test/manifest.test.ts) and [modules/community/starboard/test/service.test.ts](modules/community/starboard/test/service.test.ts).
- Run `pnpm test modules/<category>/<name>` while you work, then `pnpm check` before opening a pull request. `pnpm typecheck:tests` type-checks every test file through [tsconfig.tests.json](tsconfig.tests.json).

### 6. Catalog registration

Every module must be registered in the catalog so the bot, API and dashboard see it:

1. Add `"@openbotia/<name>": "workspace:*"` to the `dependencies` of [packages/catalog/package.json](packages/catalog/package.json).
2. Import `<name>Manifest` in [packages/catalog/src/index.ts](packages/catalog/src/index.ts) and add it to `openBotiaManifests`.
3. Add `{ "path": "../../modules/<category>/<name>" }` to the `references` in [packages/catalog/tsconfig.json](packages/catalog/tsconfig.json) so the root `tsc -b` build reaches the module. `tools/repository.test.mjs` fails if any module project is unreachable from the root `tsconfig.json`.
4. Run `pnpm install` so the workspace link is added to `pnpm-lock.yaml`, then run `pnpm check`.

[packages/catalog/test/catalog.test.ts](packages/catalog/test/catalog.test.ts) checks that every `@openbotia/*` dependency in the catalog has a matching manifest id, that setting defaults validate, and that command and slash limits hold.

### Changing an existing module

- Keep manifest `id`s and setting keys stable; add new settings, commands or migrations instead of renaming existing ones.
- Update the module's tests and any catalog or API tests affected by the change.
- If you change a public setting, check that its default still validates against the schema sent to the dashboard (`apps/api/test/manifest.test.ts`).

## Coding standards

- **TypeScript strict mode.** [tsconfig.base.json](tsconfig.base.json) enables `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature`, `verbatimModuleSyntax`, `isolatedModules`, `erasableSyntaxOnly` and `rewriteRelativeImportExtensions`. Do not weaken these settings.
- **No `any`.** `@typescript-eslint/no-explicit-any` is an error. Use `unknown` and narrow it, or define a proper type.
- **Type-only imports.** Use `import type` for types; `@typescript-eslint/consistent-type-imports` is enforced.
- **No floating promises.** Await or handle every promise; `@typescript-eslint/no-floating-promises` is enforced in `src/` files.
- **ESM with `.js` extensions.** The workspace is ESM (`"type": "module"`); relative imports use `.js` extensions, and `rewriteRelativeImportExtensions` keeps TypeScript sources compatible.
- **ESLint.** [eslint.config.js](eslint.config.js) combines `@eslint/js` recommended, `typescript-eslint` recommended, type-aware rules for `{apps,packages}/*/src` and `modules/*/*/src`, and `eslint-config-prettier`. Run `pnpm lint`.
- **Prettier.** [prettier.config.js](prettier.config.js) sets semicolons, double quotes, trailing commas and a 100-character print width. Run `pnpm format` before committing; `pnpm format:check` is part of `pnpm check` and CI.
- **Tests.** Use Vitest (`describe`, `expect`, `it` from `vitest`) with tests in each module's `test/` directory. Node's built-in test runner covers `tools/` and the Helm assets (`pnpm test:node-tools`).
- **Secrets.** Never commit tokens, keys or `.env` files. Use [.env.example](.env.example) as the template for local configuration.
- Match the style of the surrounding code and keep changes focused.

## Pull requests

Before you open a pull request:

1. Rebase or merge the latest `main` and resolve conflicts.
2. Run `pnpm check` and `pnpm --filter @openbotia/web-app build` locally. These cover the checks CI runs; CI also validates the Compose file with `docker compose --env-file .env.example config --quiet`.
3. Add or update tests for your change, and update documentation (including module manifests and this guide) when behavior changes.

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs on every pull request and on pushes to `main`:

- `pnpm install --frozen-lockfile`
- `docker compose --env-file .env.example config --quiet`
- `pnpm check`, which runs:
  - `format:check` — Prettier check across the repository
  - `lint` — ESLint
  - `typecheck` — `tsc -b` across the workspace
  - `typecheck:tests` — TypeScript check of all test files
  - `test:all` — Vitest (`test`) and Node test runner suites (`test:node-tools`)
- `pnpm --filter @openbotia/web-app build` — production build of the web dashboard

All of these checks must pass. A pull request is ready to merge when CI is green and review feedback is addressed. Keep pull requests small and focused, describe what changed and why, link related issues, and call out migrations, new settings or changes to the module catalog. Do not commit generated build output (`dist/`, `.next/`) or secrets.

## License

OpenBotia is released under the [MIT License](LICENSE). By submitting a contribution (for example a pull request, patch or documentation change), you agree that your contribution is licensed under the MIT License and that you have the right to submit it. Make sure you have permission to contribute any code you did not write yourself.
