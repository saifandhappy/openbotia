# OpenBotia architecture

OpenBotia is a self-hostable Discord bot platform built as a pnpm/TypeScript monorepo. A shared catalog of module manifests declares commands, settings, events, jobs, entitlements and data retention once; the bot, API, dashboard and SDK consume those declarations. This document describes the repository as it exists in code today, including the parts that are still placeholders.

Two terms are used throughout:

- **Wired today**: an application entry point constructs and calls the component.
- **Library primitive**: the code and tests exist, but no application entry point uses it yet.

All paths are relative to the repository root.

## 1. Monorepo layout

```text
apps/        5 applications: api, bot, jobs, media, web
packages/    11 shared packages: ai, catalog, cluster, core, db, discord, i18n, scripting, sdk, testkit, web
modules/     70 modules under modules/<category>/<name>/
tools/       load/ (load harness) and repository.test.mjs
deploy/      Dockerfile, compose.yaml, helm/openbotia/
docs/        ARCHITECTURE.md
.github/     workflows/ci.yml
```

`pnpm-workspace.yaml` includes `apps/*`, `packages/*`, `modules/*/*`, `tools/*` and `deploy/helm`, with `strictPeerDependencies: true` and `saveExact: true`. The root `package.json` requires Node.js `>=24` and pins `pnpm@12.30.1`.

### Root scripts

| Script                                              | Command                                                                                                                          | Purpose                                                                 |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `pnpm build`                                        | `tsc -b`                                                                                                                         | Build all TypeScript project references.                                |
| `pnpm typecheck`                                    | `tsc -b --pretty false`                                                                                                          | Type-check the workspace build graph.                                   |
| `pnpm typecheck:tests`                              | `tsc -p tsconfig.tests.json --pretty false`                                                                                      | Type-check `*.test.ts` files under `apps/`, `modules/` and `packages/`. |
| `pnpm test`                                         | `vitest run`                                                                                                                     | Run the root Vitest suite.                                              |
| `pnpm test:watch`                                   | `vitest`                                                                                                                         | Run Vitest in watch mode.                                               |
| `pnpm test:node-tools`                              | `node --test tools/repository.test.mjs && pnpm --filter @openbotia/load-tools test && pnpm --filter @openbotia/helm-assets test` | Run the Node test suites for repository, load and Helm assets.          |
| `pnpm test:all`                                     | `pnpm test && pnpm test:node-tools`                                                                                              | Run Vitest and the Node tool tests.                                     |
| `pnpm check`                                        | `pnpm format:check && pnpm lint && pnpm typecheck && pnpm typecheck:tests && pnpm test:all`                                      | Full local/CI gate.                                                     |
| `pnpm lint`                                         | `eslint .`                                                                                                                       | ESLint with TypeScript type-aware rules.                                |
| `pnpm format` / `pnpm format:check`                 | `prettier --write .` / `prettier --check .`                                                                                      | Formatting.                                                             |
| `pnpm build:all`                                    | `pnpm build && pnpm --filter @openbotia/web-app build`                                                                           | Build the workspace and the Next.js app.                                |
| `pnpm dev:api` / `dev:bot` / `dev:jobs` / `dev:web` | `pnpm --filter @openbotia/<app> dev`                                                                                             | Build and start an app locally (Next.js dev server for web).            |
| `pnpm db:migrate`                                   | `pnpm --filter @openbotia/db migrate`                                                                                            | Build `@openbotia/db` and run `dist/migrate.js`.                        |
| `pnpm load:smoke`                                   | `pnpm --filter @openbotia/load-tools smoke`                                                                                      | Run the local load smoke profile.                                       |
| `pnpm helm:test`                                    | `pnpm --filter @openbotia/helm-assets test`                                                                                      | Run the Helm chart asset tests.                                         |

### Applications

| App          | Package              | Entry point                                                 | Role                                                                                                                 |
| ------------ | -------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `apps/api`   | `@openbotia/api`     | `apps/api/src/index.ts`                                     | Fastify 5 HTTP API for the dashboard, developer API, public manifest/commands, health and OpenAPI.                   |
| `apps/bot`   | `@openbotia/bot`     | `apps/bot/src/index.ts`                                     | Discord gateway worker: runs migrations, registers the catalog, starts `DiscordRuntime` and a health/metrics server. |
| `apps/jobs`  | `@openbotia/jobs`    | `apps/jobs/src/index.ts`                                    | Timed job worker backed by PostgreSQL (`scheduled_jobs`) and Redis/BullMQ.                                           |
| `apps/media` | `@openbotia/media`   | `apps/media/src/index.ts` (library only; no `start` script) | Media worker contracts, resource policy and `MediaWorker`; no production adapter is configured.                      |
| `apps/web`   | `@openbotia/web-app` | `apps/web/src/app/` (Next.js App Router)                    | Public site, command browser, dashboard, status, setup, leaderboard, transcript and embed builder.                   |

### Shared packages

| Package              | Key entry point                   | Responsibility                                                                                                                                                                                                        |
| -------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/ai`        | `packages/ai/src/index.ts`        | Provider-neutral AI primitives: gateway, provider registry, `MissingAiProvider`, privacy, quotas, tenant scoping, proposal schemas and safety evaluation.                                                             |
| `packages/catalog`   | `packages/catalog/src/index.ts`   | Aggregates 68 module manifests into `openBotiaManifests`.                                                                                                                                                             |
| `packages/cluster`   | `packages/cluster/src/index.ts`   | Shard assignment (`shardIdsForWorker`, `shardForGuild`), worker config loading and staged rollout planning.                                                                                                           |
| `packages/core`      | `packages/core/src/index.ts`      | Manifest types, `CommandRegistry`, `SettingsRegistry`, settings stores, permissions/hierarchy, jobs, health, metrics, entitlements, event bus, cache invalidation, privacy coordinator and generated config commands. |
| `packages/db`        | `packages/db/src/index.ts`        | PostgreSQL pool + Drizzle schema, settings/job/identity/permission/entitlement stores, migration discovery/runner and the `migrate` CLI.                                                                              |
| `packages/discord`   | `packages/discord/src/index.ts`   | `DiscordRuntime`, slash command builder, Discord permission/hierarchy helpers, safe writes, managed webhooks and `HardenedUrlFetcher`.                                                                                |
| `packages/i18n`      | `packages/i18n/src/index.ts`      | `CatalogueTranslator`, the `en` message catalogue and `defaultTranslator`.                                                                                                                                            |
| `packages/scripting` | `packages/scripting/src/index.ts` | Message script renderer/validator for classic embeds and Components V2, conditionals and variables.                                                                                                                   |
| `packages/sdk`       | `packages/sdk/src/index.ts`       | `OpenBotiaClient`, `OpenBotiaApiError` and the shared API/web TypeScript types.                                                                                                                                       |
| `packages/testkit`   | `packages/testkit/src/index.ts`   | Mock Discord model, gateway, REST API, manual clock and `DiscordTestHarness`.                                                                                                                                         |
| `packages/web`       | `packages/web/src/index.ts`       | Manifest serialization (`serializeModuleManifests`), Ajv-based setting form validation and audit serialization.                                                                                                       |

### Modules

Modules live at `modules/<category>/<name>/` and are published as `@openbotia/<name>` (for example `modules/security/antiraid/` is `@openbotia/antiraid`). There are **70 modules** across 12 categories:

| Category         | Count | Modules                                                                                                      |
| ---------------- | ----- | ------------------------------------------------------------------------------------------------------------ |
| `administration` | 8     | backups, command-aliases, command-permissions, configure, fake-permissions, logging, setup, setup-onboarding |
| `ai`             | 2     | ai-chatbot, assistant                                                                                        |
| `analytics`      | 6     | activity-stats, invite-tracking, partner-tracking, retention, username-tracking, wrapped                     |
| `automation`     | 6     | auto-thread, custom-scripts, responders, scheduled-posts, webhooks, workflows                                |
| `branding`       | 4     | customization, persona, reskin, white-label                                                                  |
| `community`      | 7     | bump-reminder, confessions, counter-channels, discovery, starboard, tickets, voicemaster                     |
| `engagement`     | 8     | counting, economy, fun-games, giveaways, levels, streaks, swear-jar, uwulock                                 |
| `media`          | 5     | autopfp, image-editing, lastfm, music, socials                                                               |
| `messaging`      | 6     | embeds, receipts, snipe, sticky-messages, system-messages, tags                                              |
| `roles`          | 4     | auto-roles, booster-roles, reaction-roles, vanity                                                            |
| `security`       | 8     | antinuke, antiraid, automod, ban-appeals, honeypot, moderation, security-audit, verification-recovery        |
| `utilities`      | 6     | afk, afk-cards, community-utility, info, information, utility                                                |

A typical module contains:

```text
modules/<category>/<name>/
  package.json          name: @openbotia/<name>, exports ./dist/index.js
  tsconfig.json         composite project referencing packages/core (and other deps)
  src/index.ts          re-exports the manifest (and services/helpers)
  src/manifest.ts       ModuleManifest: commands, settings, events, jobs, data, intents, permissions, retention
  src/*.ts              optional services, policies, stores or helpers
  test/*.test.ts        module tests (all 70 modules have a test/ directory; 71 test files total)
  migrations/           optional SQL migrations (66 modules have a migrations/ directory)
```

Examples:

- `modules/utilities/info/src/manifest.ts` defines `infoManifest` with commands `info ping` (alias `ping`) and `info version` (alias `version`), settings `info.prefix`, `info.language`, `info.cooldown_ms`, a data declaration, intents and permissions. `modules/utilities/info/src/index.ts` exports it.
- `modules/security/antiraid/src/index.ts` exports the manifest plus `policy.ts` and `raid-state.ts`; its migration is `modules/security/antiraid/migrations/0001_antiraid.sql`.
- `modules/automation/workflows/src/manifest.ts` declares commands, settings, an event handler (`workflowTrigger`), a job declaration (`workflows.run`, queue `timed`) and entitlements. Its command handlers currently throw a configuration error unless a `workflows` service is supplied in `context.services`.

**Catalog vs. skipped modules.** `packages/catalog/src/index.ts` imports and registers **68** manifests in `openBotiaManifests`. Two alternate implementations remain in the tree and are still compiled by the root `tsconfig.json`, but are intentionally skipped by the catalog:

- `modules/administration/setup-onboarding` (the catalog uses `modules/administration/setup`)
- `modules/branding/persona` (the catalog uses `modules/branding/customization`)

`packages/catalog/test/catalog.test.ts` asserts that the registered manifests match the `@openbotia/*` module dependencies in `packages/catalog/package.json`, that module ids and setting keys are unique, that more than 600 commands register, and that the generated slash tree stays within Discord's 100-root limit.

**Module migrations.** 66 modules have a `migrations/` directory (one `0001_*.sql` file each). The migration discovery in `packages/db/src/migrations.ts` skips `setup-onboarding` and `persona`, so **64 module migrations** are part of the migration plan. Four modules have no migrations: `administration/configure`, `administration/fake-permissions`, `utilities/info` and `utilities/information`.

### TypeScript build graph

`tsconfig.base.json` enables strict settings (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature`, `verbatimModuleSyntax`, `isolatedModules`, `erasableSyntaxOnly`, `rewriteRelativeImportExtensions`, declarations and source maps) targeting ES2023 with `NodeNext` modules.

The root `tsconfig.json` is a solution file referencing `apps/api`, `apps/bot`, `apps/jobs`, `apps/media`, `apps/web`, `packages/cluster`, `packages/testkit`, `modules/administration/setup-onboarding` and `modules/branding/persona`. Those projects reference the rest transitively:

- `apps/bot` references `packages/catalog`, `packages/core`, `packages/db`, `packages/discord`, `packages/i18n` and `modules/utilities/info`.
- `apps/api` references `packages/catalog`, `packages/core`, `packages/db`, `packages/sdk`, `packages/web` and `modules/utilities/info`.
- `apps/jobs` references `packages/core` and `packages/db`.
- `packages/catalog` references `packages/core` and all 68 catalogued modules.
- `apps/web` references `packages/sdk` and `packages/web` (Next.js uses `moduleResolution: "Bundler"` and `noEmit`).

`tsconfig.tests.json` type-checks `apps/**/*.test.ts`, `modules/**/*.test.ts` and `packages/**/*.test.ts` with `types: ["node", "vitest/globals"]`.

## 2. Command flow

```mermaid
flowchart TD
  subgraph Discord["Discord"]
    GW["Gateway events"]
    REST["Message / interaction replies"]
  end

  subgraph BotApp["apps/bot/src/index.ts"]
    BOOT["loadBotConfig()<br/>runMigrations()<br/>IdentityRepository.ensureBot()"]
    REG["CommandRegistry.registerModules(openBotiaManifests)<br/>SettingsRegistry.registerModules(openBotiaManifests)"]
    RT["DiscordRuntime<br/>packages/discord/src/runtime.ts"]
  end

  subgraph Core["packages/core"]
    CR["CommandRegistry<br/>command-registry.ts"]
    CFG["generateConfigCommands()<br/>settings-commands.ts"]
    AUTH["authorizeCommand()<br/>permissions.ts"]
    SR["SettingsRegistry<br/>settings-registry.ts"]
  end

  subgraph Catalog["Catalog and module"]
    CAT["openBotiaManifests<br/>packages/catalog/src/index.ts"]
    MAN["Module manifest + handler<br/>e.g. modules/utilities/info/src/manifest.ts"]
  end

  subgraph DB["packages/db"]
    PG[("PostgreSQL<br/>settings + audit_entries")]
  end

  GW -->|"MessageCreate / InteractionCreate"| RT
  BOOT --> REG
  CAT --> REG
  REG --> CR
  CR --> CFG
  CFG --> SR
  RT -->|"parsePrefix() / findSlash()"| CR
  CR -->|"CommandDefinition"| RT
  RT -->|"execute(): scope, hooks, authorizeCommand(),<br/>entitlements, cooldown, hierarchy"| AUTH
  RT -->|"command.handler(context)"| MAN
  MAN -->|"CommandReply"| RT
  RT -->|"safeDiscordWrite()"| REST
  RT -->|"settings.get(info.prefix, info.language)"| SR
  SR -->|"PostgresSettingsStore"| PG
  RT -->|"onReady: buildSlashCommands()"| REST
```

### 2.1 Bot startup wiring

`apps/bot/src/index.ts` is the composition root for the bot:

1. `loadBotConfig()` (`apps/bot/src/config.ts`) validates `DATABASE_URL` (required URL), optional `DISCORD_TOKEN` (blank is treated as unset), `DISCORD_APPLICATION_ID` (default `"1"`), `BOT_NAME` (default `"OpenBotia"`), `REGISTER_SLASH_COMMANDS` (default `true`), `HEALTH_PORT` (default `8080`), `LOG_LEVEL` and `OPENBOTIA_VERSION`.
2. Creates a pino logger (redacting `DISCORD_TOKEN` and `DATABASE_URL`), a `MetricsRegistry`, and starts the health server on `HEALTH_PORT` (`apps/bot/src/health-server.ts`).
3. Opens PostgreSQL with `createDatabase(config.DATABASE_URL)`, runs `runMigrations(connection.pool)`, then marks the database healthy and sets `openbotia_database_ready` to `1`.
4. Ensures the bot identity row with `new IdentityRepository(connection.db).ensureBot(config.DISCORD_APPLICATION_ID, config.BOT_NAME)`.
5. Builds `new CommandRegistry().registerModules(openBotiaManifests)` and `new SettingsRegistry({ store: new PostgresSettingsStore(connection.db), onChanged }).registerModules(openBotiaManifests)`.
6. Constructs `new DiscordRuntime({ commands, settings, translator: defaultTranslator, botId, version, logger, token?, registerCommands, metrics })`.
7. Subscribes to `Events.GuildCreate` / `Events.GuildDelete` to call `identities.touchGuild` / `identities.markGuildLeft`.
8. Calls `runtime.start()`, polls `runtime.isReady()` every second to update health and `openbotia_gateway_ready`, and handles `SIGTERM`/`SIGINT` by stopping the runtime, closing the database and closing the health server.

If `DISCORD_TOKEN` is unset, `DiscordRuntime.start()` logs a warning and returns without logging in; the health server still runs. The `gateway` health probe treats `!tokenConfigured || gateway` as healthy, so an offline bot can report ready once the database is healthy.

### 2.2 Discord runtime

`packages/discord/src/runtime.ts` defines `DiscordRuntime`:

- Creates a discord.js `Client` with intents `Guilds`, `GuildMessages` and `MessageContent`, and `allowedMentions: { parse: [], repliedUser: true }`.
- On `ClientReady`, sets ready and, unless `registerCommands === false`, builds slash payloads with `buildSlashCommands(commands.slashCommands(translator))` (`packages/discord/src/slash-commands.ts`) and registers them globally with `client.application.commands.set(payload)`.
- Handles `MessageCreate` through `handleMessage()` (prefix transport) and `InteractionCreate` for chat-input commands through `handleSlash()` (slash transport). Other interaction types are ignored.
- Tracks gateway errors and shard disconnects by clearing the ready flag.

**Prefix path (`handleMessage`):**

1. Ignores bot authors and DMs (`message.guild === null`).
2. Reads the guild's `info.prefix` setting through `SettingsRegistry.get`.
3. If the message is only a bot mention, replies with the current prefix.
4. Otherwise strips the prefix or a bot mention; ignores messages that match neither.
5. Calls `commands.parsePrefix(input)`; if no command matches, returns silently.
6. Builds a `CommandContext` with `botId`, `guildId`, `channelId`, `actorId`, `transport: "prefix"`, parsed `args`/`flags`, `services: { translator, settings, version, latency }` and `locale` from the guild's `info.language` setting.
7. Calls `execute(command, context, message.member)` and replies with `result.content` via `safeDiscordWrite` (`packages/discord/src/writes.ts`, retries on 429/5xx) with `allowedMentions: { parse: [], repliedUser: false }`.
8. `CommandInputError` messages are returned to the user; unexpected errors are logged with a generated reference.

**Slash path (`handleSlash`):**

1. Rejects non-guild interactions with an ephemeral "Commands are only available in servers." reply.
2. Builds the command path from `commandName`, optional subcommand group and optional subcommand.
3. Resolves the command with `commands.findSlash(path, interaction.commandName === "config" ? interaction.options.getString("module") : null)`.
4. Defers an ephemeral reply, reads declared arguments and flags from the interaction options (with flag defaults), and builds a `CommandContext` with `transport: "slash"` and `locale: interaction.locale`.
5. Calls `execute(...)` and edits the deferred reply with the result content. Errors become an ephemeral error message (with usage for `CommandInputError`).

**Shared execution (`execute`):**

1. Increments `openbotia_discord_commands_total` with `transport` and `command` labels.
2. Rejects `scope === "dm"` commands and missing guild members.
3. Resolves the owning module with `commands.moduleFor(command)`.
4. Calls the optional hooks if supplied: `moduleEnabled`, `commandEnabled`, `fakePermissions.list`, `resolveSpecialGate` for each `specialGates` entry.
5. Builds a `PermissionPrincipal` with `permissionPrincipal(member, { isBotOperator })` (`packages/discord/src/permissions.ts`) and calls `authorizeCommand(command, principal, facts)` (`packages/core/src/permissions.ts`). Denials increment `openbotia_discord_commands_denied_total` and throw the decision reason.
6. If the command declares an `entitlement` and `entitlements` is configured, checks `entitlements.check(...)` with `entitlementCurrent`.
7. Enforces a per-guild/channel/actor/command cooldown (`command.cooldownMs ?? 1_000`).
8. For `moderation ban` / `moderation kick` targets and role commands (`reaction-roles`, `auto-roles`, `vanity`, `levels`, `invite-tracking`) with a `role` argument, refreshes the member/bot/roles and runs `discordMemberHierarchy` or `discordRoleHierarchy` before invoking the handler.
9. Calls `command.handler(context)` (or the enriched context with resolved target/role IDs and `authority`/role-rank services) and observes `openbotia_discord_command_duration_seconds`.

**What the current bot entry point wires.** `apps/bot/src/index.ts` passes only `commands`, `settings`, `translator`, `botId`, `version`, `logger`, optional `token`, `registerCommands` and `metrics`. The optional `DiscordRuntime` hooks (`moduleEnabled`, `commandEnabled`, `fakePermissions`, `entitlements`, `resolveSpecialGate`, `entitlementCurrent`, `botOperatorIds`) are implemented in the runtime but are **not** passed by the bot entry point today. Likewise, `EventBus` (`packages/core/src/event-bus.ts`) is not instantiated by the bot entry point, so module `events` declarations (present in 29 modules) are not dispatched by the current bot process.

### 2.3 Command registry

`packages/core/src/command-registry.ts` defines `CommandRegistry`:

- `registerModule(manifest)` rejects duplicate module ids, registers every `manifest.commands` entry and generates config commands with `generateConfigCommands(manifest)` (`packages/core/src/settings-commands.ts`). Each command is indexed under its lower-cased path and every alias; conflicts throw `RegistryConflictError`.
- `parsePrefix(input)` tokenizes the line (`tokenizeCommandLine` in `packages/core/src/command-parser.ts`, supporting quotes and backslash escapes), finds the longest matching token path, and parses arguments/flags with `parseCommandTokens` (choices, min/max, minLength/maxLength, `duration` parsing, `--flag=value` or `--flag value`, boolean flags, rest arguments and defaults).
- `find(path)` looks up a command by path or alias. `findSlash(path, moduleId)` resolves the shared `config` slash root: `["config", action]` plus the `module` option maps to `["config", moduleId, action]` and only matches generated config commands; hidden commands and config commands are otherwise excluded.
- `slashCommands(translator, locale)` groups commands by root name, skips `slashExposure: "hidden"` commands and paths longer than three segments, and exposes the four shared config actions once under a `config` root with a required `module` option. It throws on direct-command/group conflicts and sorts roots alphabetically.
- `help(translator, locale)` returns translated summaries, descriptions, aliases, usage and examples.

### 2.4 Module manifest and handler

`packages/core/src/manifest.ts` defines the `ModuleManifest` contract: `id`, `name`, `description`, `defaultEnabled`, optional `commands`, `settings`, `events`, `collections`, `entitlements`, `jobs`, `data`, `variables`, `intents`, `permissions`, and required `retention`.

A command is a `CommandDefinition` with a `path` tuple, optional `aliases`, localized `summary`/`description`, `arguments`, `flags`, `permission` or `permissionForArgs`, `botPermissions`, `specialGates`, `entitlement`, `scope` (`guild` | `dm` | `both`), `cooldownMs`, `slashExposure`, `examples` and a `handler(context)` returning `CommandReply | void`.

Concrete example: `modules/utilities/info/src/manifest.ts` exports `infoManifest`:

- `info ping` (alias `ping`): reads `context.services["translator"]` and `latency`, translates `commands.info.ping.reply`, returns `{ content, ephemeral: context.transport === "slash" }`.
- `info version` (alias `version`): translates `commands.info.version.reply` with the running version.
- Settings: `info.prefix` (string, default `","`), `info.language` (`z.enum(["en"])`, default `"en"`), `info.cooldown_ms` (integer 0–60,000, default `1_000`), all guild-scoped with `manage_server` permission.
- Data declaration `info_settings` and intents/permissions metadata.

`modules/utilities/info/src/index.ts` re-exports `infoManifest`; `packages/catalog/src/index.ts` imports it and includes it in `openBotiaManifests`.

### 2.5 Generated config commands

For every manifest with settings, `generateConfigCommands(manifest)` (`packages/core/src/settings-commands.ts`) creates four commands:

- `config <module> list` (alias `config <module>`)
- `config <module> get <setting>`
- `config <module> set <setting> <value>`
- `config <module> reset <setting>`

The handlers read `context.services["settings"]` (the `SettingsRegistry` passed by `DiscordRuntime`) and call `get`, `set` or `reset` with a `SettingsTarget` derived from the setting scope (guild, channel, member/user) and a write context whose `source` is `discord-slash` or `discord-prefix`. Sensitive settings are shown as `[redacted]`. Permissions are derived from the settings: if a module mixes permissions the list command requires `administrator`; individual operations use `permissionForArgs` to check the selected setting's permission.

## 3. Data layer

### 3.1 PostgreSQL connection and schema

`packages/db/src/database.ts` creates a `pg` `Pool` (`max: 10`, `application_name: "openbotia"`) and a Drizzle ORM database (`drizzle-orm/node-postgres`) bound to `packages/db/src/schema.ts`. `createDatabase(url)` returns `{ db, pool, close() }`.

`packages/db/src/schema.ts` mirrors the SQL migrations:

| Table                    | Key columns                                                                                                                                                             | Purpose                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `bots`                   | `id` uuid PK, `application_id` bigint unique, `name`, `created_at`                                                                                                      | Bot identity row; `IdentityRepository.ensureBot` upserts by application id.             |
| `guilds`                 | `(bot_id, guild_id)` PK, `prefix`, `language`, `joined_at`, `left_at`                                                                                                   | Guild membership tracking; `touchGuild` / `markGuildLeft`.                              |
| `settings`               | `(bot_id, guild_id, scope_id, setting_key)` PK, `value` jsonb, `updated_at`                                                                                             | Current setting values.                                                                 |
| `audit_entries`          | `id` uuid PK, target columns, `setting_key`, `old_value`, `new_value`, `actor_id`, `actor_kind`, `source`, `batch_id`, `undo_of`, `created_at`, `undone_at`             | Append-only settings audit trail.                                                       |
| `scheduled_jobs`         | `id` varchar(191) PK, `queue`, `type`, `payload` jsonb, `run_at`, `status` (`job_status` enum), `attempts`, `max_attempts`, `lease_until`, `completed_at`, `last_error` | Durable job source of truth.                                                            |
| `module_state`           | `(bot_id, guild_id, module_id)` PK, `enabled`, `updated_at`                                                                                                             | Per-guild module enable/disable state (table exists; no code reads or writes it today). |
| `fake_permission_grants` | `(bot_id, guild_id, role_id, permission_key)` PK, `granted_by`, `granted_at`                                                                                            | Fake permission grants for roles.                                                       |
| `entitlement_grants`     | `(bot_id, subject_kind, subject_id)` PK, `tier_id`, `source`, `created_at`, `expires_at`                                                                                | Entitlement tier grants.                                                                |

The foundation migrations are `packages/db/migrations/0001_foundations.sql` (enum `job_status`; tables `bots`, `guilds`, `settings`, `audit_entries`, `scheduled_jobs`, `module_state`) and `packages/db/migrations/0002_foundation_contracts.sql` (tables `fake_permission_grants`, `entitlement_grants`).

### 3.2 Migration discovery and runner

`packages/db/src/migrations.ts` implements a forward-only, checksummed migration runner:

- `loadMigrationPlan()` loads the foundation directory `packages/db/migrations/` first, then discovers additional directories:
  - `packages/*/migrations` excluding `db` (today: `packages/ai/migrations/0001_ai_controls.sql`).
  - `modules/<category>/<name>/migrations`, skipping the basenames `persona` and `setup-onboarding` (the same two alternates skipped by the catalog).
- Each discovered migration is named `<sanitized-directory-name>/<filename>` (for example `ai/0001_ai_controls.sql`, `antiraid/0001_antiraid.sql`), sorted by name, and checksummed with SHA-256. The plan currently contains **67 migrations**: 2 foundation + 1 AI package + 64 module migrations.
- `applyMigrations(client, migrations, lockId)` takes a PostgreSQL advisory lock (`pg_advisory_lock(0x4f50424f)`), creates `schema_migrations (name, checksum, applied_at)` if needed, verifies that every applied migration still exists in the repository and that its checksum matches (failing on changed SQL), applies each new migration inside a transaction and records its name and checksum. It also maps legacy `1\d{2}0_<module>_<file>` ledger names to the current `<module>/0001_<file>` names.
- `runMigrations(pool)` checks out a client, loads the plan and applies it.
- `packages/db/src/migrate.ts` is the CLI: it requires `DATABASE_URL`, runs `runMigrations`, prints either `Applied migrations: ...` or `Database migrations are already current.`, and closes the connection. It is exposed as `pnpm db:migrate` and as the Docker `migrate` target (`node packages/db/dist/migrate.js`).

Migrations are also run at application startup: `apps/bot/src/index.ts`, `apps/jobs/src/index.ts` and `apps/api/src/runtime.ts` (when `DATABASE_URL` is set) all call `runMigrations` under the same advisory lock.

**Module migrations.** 66 modules ship a `migrations/` directory with one `0001_*.sql` file (for example `modules/security/antiraid/migrations/0001_antiraid.sql` creates `antiraid_rules`, `antiraid_whitelist`, `antiraid_username_patterns` and `antiraid_raid_events`). Two of those 66 (`setup-onboarding`, `persona`) are skipped by discovery, leaving 64 module migrations in the plan. `packages/ai/migrations/0001_ai_controls.sql` creates `ai_privacy_choices`, `ai_feature_controls`, `ai_daily_usage` and `ai_instance_daily_spend`.

### 3.3 Stores and settings flow

- `PostgresSettingsStore` (`packages/db/src/settings-store.ts`) implements the core `SettingsStore` interface: `get` reads `settings`; `write` upserts the setting and inserts an `audit_entries` row in one transaction; `undo` locks the original audit row with `FOR UPDATE`, marks `undone_at`, upserts the restored value and inserts a new audit row; `findAudit` and `listAudit` query audit entries for a target.
- `SettingsRegistry` (`packages/core/src/settings-registry.ts`) validates defaults and writes with each setting's Zod schema, optionally checks an `authorizer` and `entitlements`, writes through the store, invalidates its in-memory cache, and calls `onChanged`. `get` falls back to the setting default and caches values. `listAudit` redacts old/new values for sensitive settings.
- `MemorySettingsStore` (`packages/core/src/settings-store.ts`) is the in-memory test implementation.
- `IdentityRepository` (`packages/db/src/identities.ts`) upserts bots and tracks guild joins/leaves.
- `PostgresJobStore` (`packages/db/src/job-store.ts`) implements `schedule` (upsert by id, resetting status/attempts), `get`, `listDue` (pending/failed with attempts remaining, or running with an expired lease), `claim` (atomic update to `running` with incremented attempts and a lease), `complete` and `fail` (with expected-attempt guards).
- `PostgresFakePermissionStore` (`packages/db/src/permission-store.ts`) and `PostgresEntitlementGrantStore` (`packages/db/src/entitlement-store.ts`) implement the corresponding core store interfaces.
- Core also provides `MemoryJobStore`, `MemoryFakePermissionStore` and `MemoryEntitlementGrantStore` for tests.

### 3.4 Redis usage

Redis is used by `apps/jobs` today:

- `apps/jobs/src/index.ts` connects with `ioredis` (`new Redis(config.REDIS_URL, { maxRetriesPerRequest: null })`), constructs `BullMqJobQueue` (`apps/jobs/src/bullmq-queue.ts`) and a BullMQ `Worker` on queue `"timed"` with `concurrency: 10`.
- `BullMqJobQueue` implements the core `JobQueue` interface. It keeps one BullMQ `Queue` per queue name, derives the BullMQ job id from `sha256(job.id)`, skips re-enqueueing when the existing job has the same `version` (`job.updatedAt.toISOString()`), removes and re-adds non-active jobs when the version changes, sets `delay` from `runAt`, `attempts: 1`, and `removeOnComplete`/`removeOnFail: true`. Retries are owned by PostgreSQL (`scheduled_jobs`), not BullMQ.
- `apps/jobs` calls `coordinator.restoreDue()` at startup and every 15 seconds to re-enqueue due jobs from PostgreSQL.
- `packages/core/src/invalidation.ts` defines a Redis pub/sub cache-invalidation transport (`RedisInvalidationTransport`, `CacheInvalidationBus`, channel `openbotia:cache-invalidation`) and `bindCacheInvalidation`, but no app entry point wires it today.
- Docker Compose runs `redis:7-alpine` with `redis-server --appendonly yes` and a `redis-data` volume.

## 4. API, web dashboard, SDK and OpenAPI

### 4.1 API application

`apps/api/src/index.ts` loads `ApiConfig` (`apps/api/src/config.ts`), calls `createRuntimeDependencies(config)` (`apps/api/src/runtime.ts`), builds the Fastify server with `buildApiServer(dependencies, { logger: true })` (`apps/api/src/server.ts`), listens on `HOST`/`PORT` (defaults `127.0.0.1:4000`), and closes the server and runtime on `SIGINT`/`SIGTERM`.

**Configuration defaults** (`apps/api/src/config.ts`): `PORT=4000`, `HOST=127.0.0.1`, `PUBLIC_BASE_URL=http://127.0.0.1:4000`, `WEB_BASE_URL=http://127.0.0.1:3000`, `WEB_ORIGINS=http://127.0.0.1:3000` (explicit origins only; `*` is rejected), `SESSION_STORE=unavailable` (`unavailable` | `memory`), `SESSION_IDLE_SECONDS=7200`, `SESSION_LIFETIME_SECONDS=86400`, `OPERATOR_MAX_AGE_SECONDS=900`, `OPERATOR_USER_IDS=""`, optional `DISCORD_APPLICATION_ID`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `TOKEN_VAULT_KEY`, `DATABASE_URL`. In `NODE_ENV=production`, secure cookies are required, `SESSION_STORE=memory` is rejected and `PUBLIC_BASE_URL` must use HTTPS.

**Fastify setup** (`apps/api/src/server.ts`): body limit 64 KiB, request ids from `x-request-id` or UUID, `trustProxy: false`, `maxParamLength: 256`, and plugins:

- `@fastify/cookie`
- `@fastify/cors` with credentials, explicit methods/headers and an origin allowlist from `allowedOrigins`
- `@fastify/helmet` with a strict CSP (allows `https://cdn.discordapp.com` images and `connect-src` to the configured web origins)
- `@fastify/rate-limit` globally at 600 requests/minute, keyed by a SHA-256 of credential + guild id; individual routes override limits (for example `/v1/status` 120/minute, auth routes 30/minute)
- `@fastify/swagger` generating OpenAPI 3.1.0 with security schemes `sessionCookie` (`__Host-openbotia_session`), `bearerKey` and `csrfToken` (`x-csrf-token`)

Errors use the problem shape `{ "error": { "code", "message", "requestId", "field?" } }` (`apps/api/src/errors.ts`). `SettingValidationError` maps to 422 `validation_failed` with `field: "value"`; Fastify validation errors map to 422; rate limits to 429 `rate_limited`; unexpected errors to 500 `internal_error` without leaking details. Responses carry `x-request-id`, and authenticated responses default to `cache-control: no-store`.

**Authorization** (`apps/api/src/security/authorize.ts`): every route must declare `config.authorization`; a missing policy fails closed with 500 `route_authorization_missing`. Policies are `public`, `session`, `operator` and `tenant` (with optional `scope` and `access: "member" | "manage_server"`). Authentication accepts either:

- `Authorization: Bearer obk_...` API keys, hashed with SHA-256 and looked up in `dependencies.apiKeys` (currently `UnavailableApiKeyStore`, so no key can authenticate today), or
- the `__Host-openbotia_session` cookie, resolved by `readSession` (`apps/api/src/security/session.ts`), which checks expiry/idle time, decrypts tokens with the `TokenVault`, refreshes expiring tokens through OAuth, and updates `lastSeenAt`.

Session writes require an allowed `Origin` and a matching `x-csrf-token`. Operator routes require `operator: true` and re-authentication within `operatorMaxAgeMs`. Tenant routes check either the API key's `botId`/`guildId`/`scopes` or the Discord guild authorization provider (`manage_server` by default, `member` for ticket reads/writes).

**Routes:**

| File                               | Routes                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/routes/public.ts`    | `GET /health/live`, `GET /health/ready`, `GET /v1/status`, `GET /v1/manifest`, `GET /v1/commands` (filters `q`, `module`, `permission`), `GET /v1/public/guilds/:guildId/leaderboard`, `GET /v1/openapi.json`                                                                                                                                   |
| `apps/api/src/routes/auth.ts`      | `GET /v1/auth/discord` (PKCE + state, redirects to Discord), `GET /v1/auth/discord/callback`, `GET /v1/auth/session`, `GET /v1/me/guilds`, `POST /v1/auth/logout`                                                                                                                                                                               |
| `apps/api/src/routes/dashboard.ts` | `GET /v1/guilds/:guildId/manifest`, `GET`/`PUT /v1/guilds/:guildId/settings/:key`, `GET /v1/guilds/:guildId/audit`, `POST /v1/guilds/:guildId/audit/:id/undo`, `GET /v1/setup/:token`                                                                                                                                                           |
| `apps/api/src/routes/developer.ts` | Tickets: `GET /v1/guilds/:guildId/tickets`, `GET .../tickets/:ticketId`, `GET .../transcript`, `POST .../reply`, `POST .../claim`, `POST .../close`, `POST .../reopen`. Giveaways: `GET`/`POST /v1/guilds/:guildId/giveaways`, `GET`/`PATCH .../giveaways/:giveawayId`, `GET .../entries`, `POST .../end`, `POST .../reroll`, `POST .../cancel` |

**Services and runtime wiring** (`apps/api/src/runtime.ts`, `apps/api/src/services/`):

- When `DATABASE_URL` is set, the runtime requires `DISCORD_APPLICATION_ID`, opens PostgreSQL, runs migrations, ensures the bot identity, builds a `SettingsRegistry` with `PostgresSettingsStore`, and exposes `CoreSettingsService` (`apps/api/src/services/core-settings.ts`). Otherwise settings use `UnavailableSettingsService`.
- `CoreSettingsService` reads values with a SHA-256 version hash, updates with optimistic concurrency (`expectedVersion`), lists and undoes audit entries, and redacts sensitive settings. It rejects non-guild settings at the route layer (403), sensitive writes (400 `sensitive_setting_unavailable`), and audit `reason` input (422 `audit_reason_unavailable`).
- `ProductionStatusService` (`apps/api/src/services/status.ts`) reports `/health/ready` from the database check and session-store mode (`persistent` → ok, `memory` → degraded, `unavailable` → unavailable), and `/v1/status` components for API, Database and Sessions (mapped from the readiness checks) plus Discord, Settings, Tickets and Giveaways (`operational` or `not_configured`). Incidents are always `[]`.
- Session storage is `MemorySessionStore` when `SESSION_STORE=memory`, otherwise `UnavailableSessionStore`. OAuth flow storage is `MemoryOAuthFlowStore` only when the session store is memory, otherwise `UnavailableOAuthFlowStore`.
- `DiscordHttpOAuthClient` (`apps/api/src/security/oauth.ts`) is created when `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` are set; it uses scopes `identify guilds` and PKCE S256. `TOKEN_VAULT_KEY` enables `AesGcmTokenVault` (AES-256-GCM, 32-byte base64url key) and is required whenever OAuth is configured; otherwise `UnavailableTokenVault` is used.
- `DiscordGuildAuthorizationProvider` (`apps/api/src/security/guilds.ts`) is used when OAuth is configured; it fetches `/users/@me/guilds` with a 30-second cache and derives `manage_server`/`administrator`. Otherwise `UnavailableGuildAuthorizationProvider` is used.
- Tickets, giveaways, setup, leaderboards and API keys are always the `Unavailable*` implementations from `apps/api/src/services/contracts.ts` today (`UnavailableTicketService`, `UnavailableGiveawayService`, `UnavailableSetupService`, `UnavailableLeaderboardService`, `UnavailableApiKeyStore`). Routes backed by those services return 503 `capability_unavailable`; the public leaderboard route checks `leaderboards.available` and throws `unavailable` (503) before calling the service.

### 4.2 OpenAPI

- `@fastify/swagger` generates the OpenAPI 3.1.0 document from the registered Fastify route schemas. At runtime, `GET /v1/openapi.json` returns `app.swagger()` with `cache-control: public, max-age=60`.
- `apps/api/openapi/openapi.json` is the checked-in generated document (30 paths). It is produced by `pnpm --filter @openbotia/api openapi`, which runs `pnpm build && node dist/export-openapi.js && prettier --write openapi/openapi.json`.
- `apps/api/src/export-openapi.ts` builds the API server with `createUnavailableDependencies(serializeModuleManifests([infoManifest]))` and `logger: false`, calls `app.ready()`, writes `app.swagger()` to `apps/api/openapi/openapi.json`, and closes the app. The manifest passed there is only the `info` manifest; the route schemas themselves are static.

### 4.3 Web dashboard

`apps/web` is a Next.js `16.5.3` App Router application (`react`/`react-dom` `19.3.1`) with `output: "standalone"` (`apps/web/next.config.ts`). It uses `@openbotia/sdk` for API calls and `@openbotia/web` for setting field models and validation.

- `apps/web/src/proxy.ts` runs on every request except `_next/static`, `_next/image` and `favicon.ico`, generates a per-request nonce and sets a strict Content-Security-Policy (allowing the configured `NEXT_PUBLIC_API_URL` origin in `connect-src` and `https://cdn.discordapp.com` in `img-src`). `apps/web/src/app/layout.tsx` sets `dynamic = "force-dynamic"` so each response gets a fresh nonce.
- `apps/web/next.config.ts` adds `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` and a restrictive `Permissions-Policy`.
- `apps/web/src/lib/api.ts` creates an `OpenBotiaClient` from `NEXT_PUBLIC_API_URL`; if the variable is unset, `createClient()` throws `WebConfigurationError` and pages show a configuration message instead of live data.
- `apps/web/scripts/copy-static.mjs` copies `.next/static` into `.next/standalone/apps/web/.next/static` after `next build`; `pnpm --filter @openbotia/web-app start` runs `node .next/standalone/apps/web/server.js`.

Pages under `apps/web/src/app/`:

| Route                                             | Files                                                                                                                                                                 | API calls / behavior                                                                                                                                                                   |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                               | `apps/web/src/app/page.tsx`                                                                                                                                           | Static landing page linking to `/dashboard` and `/commands`.                                                                                                                           |
| `/commands`                                       | `apps/web/src/app/commands/page.tsx`, `apps/web/src/app/commands/commands-browser.tsx`                                                                                | `GET /v1/commands`; client-side search, permission and transport filters, 24 per page.                                                                                                 |
| `/dashboard`                                      | `apps/web/src/app/dashboard/page.tsx`, `apps/web/src/app/dashboard/dashboard-home.tsx`                                                                                | `GET /v1/auth/session`, `GET /v1/me/guilds`, `POST /v1/auth/logout`; lists manageable guilds.                                                                                          |
| `/dashboard/[guildId]`                            | `apps/web/src/app/dashboard/[guildId]/page.tsx`, `apps/web/src/app/dashboard/[guildId]/guild-settings.tsx`, `apps/web/src/app/dashboard/[guildId]/setting-editor.tsx` | `GET /v1/guilds/:guildId/manifest`, `GET .../audit`, `GET`/`PUT .../settings/:key`; edits guild-scoped settings and shows recent audit entries.                                        |
| `/docs`                                           | `apps/web/src/app/docs/page.tsx`                                                                                                                                      | Links to `/commands`, `${NEXT_PUBLIC_API_URL}/v1/manifest` and `${NEXT_PUBLIC_API_URL}/v1/openapi.json`.                                                                               |
| `/embed-builder`                                  | `apps/web/src/app/embed-builder/page.tsx`, `apps/web/src/app/embed-builder/builder.tsx`                                                                               | Local-only builder using `apps/web/src/lib/embed.ts`; validates Discord limits, stores a draft in `localStorage` (`openbotia:embed-draft:v1`) and copies JSON; never sends to Discord. |
| `/guilds/[guildId]/tickets/[ticketId]/transcript` | `apps/web/src/app/guilds/[guildId]/tickets/[ticketId]/transcript/page.tsx`, `apps/web/src/app/guilds/[guildId]/tickets/[ticketId]/transcript/transcript.tsx`          | `GET /v1/auth/session`, `GET /v1/guilds/:guildId/tickets/:ticketId/transcript`.                                                                                                        |
| `/leaderboards/[guildId]`                         | `apps/web/src/app/leaderboards/[guildId]/page.tsx`, `apps/web/src/app/leaderboards/[guildId]/leaderboard.tsx`                                                         | `GET /v1/public/guilds/:guildId/leaderboard`.                                                                                                                                          |
| `/legal/[kind]`                                   | `apps/web/src/app/legal/[kind]/page.tsx`                                                                                                                              | `terms` or `privacy` only; renders `NEXT_PUBLIC_TERMS_TEXT` / `NEXT_PUBLIC_PRIVACY_TEXT` or a notice that no text is configured.                                                       |
| `/setup/[token]`                                  | `apps/web/src/app/setup/[token]/page.tsx`, `apps/web/src/app/setup/[token]/setup-invitation.tsx`                                                                      | `GET /v1/auth/session`, `GET /v1/setup/:token`; displays invitation steps and notes that applying a setup preset requires the setup transaction service.                               |
| `/status`                                         | `apps/web/src/app/status/page.tsx`, `apps/web/src/app/status/status-page.tsx`                                                                                         | `GET /v1/status`; shows components and incidents (incidents are currently always empty).                                                                                               |

`apps/web/src/components/site-header.tsx` provides navigation (Commands, Docs, Embed builder, Status, Dashboard) and a theme toggle (`dark`, `light`, `contrast`, persisted in `localStorage` under `openbotia:theme`). `site-footer.tsx` links to `/legal/terms`, `/legal/privacy` and optional `NEXT_PUBLIC_SOURCE_URL`.

### 4.4 SDK and web schemas

`packages/sdk`:

- `OpenBotiaClient` (`packages/sdk/src/client.ts`) wraps `fetch` with a normalized `baseUrl`, `credentials: "include"` by default, optional `apiKey` (`Authorization: Bearer ...`) and optional `csrfToken` (`x-csrf-token` on state-changing requests when no API key is set). Methods cover session/logout/guilds, manifest/commands/status/health, public leaderboard, setup invitation, guild manifest/settings/audit/undo, tickets and giveaways.
- `OpenBotiaApiError` and `errorFromResponse` (`packages/sdk/src/errors.ts`) parse the API problem shape and expose `status`, `code`, `requestId` and optional `field`.
- `packages/sdk/src/types.ts` defines the shared JSON types used by the API, SDK and web app (`ManifestDocument`, `WebModule`, `WebCommand`, `WebSetting`, `SettingValueResponse`, `AuditEntryView`, `StatusSnapshot`, `HealthResponse`, ticket/giveaway/leaderboard/setup types, etc.).

`packages/web`:

- `packages/web/src/manifest.ts` converts `ModuleManifest` values into the JSON-safe `ManifestDocument` (`schemaVersion: 1`), using Zod's `toJSONSchema` for settings, omitting defaults for sensitive settings, and providing `commandSearchText` for `/v1/commands` filtering.
- `packages/web/src/forms.ts` derives form field models (`boolean`, `integer`, `number`, `choice`, `secret`, `json`, `text`) and validates values against the generated JSON Schema with Ajv 2020 (`validateWebSetting`).
- `packages/web/src/audit.ts` serializes audit entries for the dashboard and redacts sensitive setting values to `"[redacted]"`.

`packages/i18n` provides `CatalogueTranslator` (`packages/i18n/src/translator.ts`), the English catalogue (`packages/i18n/src/catalogues/en.ts`) and `defaultTranslator`. Only `en` is present today, and the `info.language` setting schema is `z.enum(["en"])`.

## 5. Jobs, media, AI, cluster and other shared packages

### 5.1 Jobs (`apps/jobs`, `packages/core/src/jobs.ts`)

`apps/jobs/src/index.ts`:

1. Loads `JobsConfig` (`apps/jobs/src/config.ts`): required `DATABASE_URL` and `REDIS_URL`, `HEALTH_PORT` (default `8081`), `LOG_LEVEL`.
2. Starts the health server (`apps/jobs/src/health-server.ts`) with probes `database`, `redis` and `worker`; exposes `/livez`, `/healthz`, `/readyz` and `/metrics` through `workerHealthHandler` (`packages/core/src/worker-health.ts`).
3. Opens PostgreSQL, runs migrations, marks `database` healthy.
4. Connects Redis, creates `BullMqJobQueue`, `PostgresJobStore`, `JobCoordinator`, `JobDeclarationRegistry` and registers **only** `foundationJobsManifest` (`apps/jobs/src/job-manifest.ts`) with both the declaration registry and the coordinator.
5. Starts a BullMQ `Worker` on queue `"timed"` with concurrency 10. Each job carries `{ id }`; the worker calls `coordinator.execute(jobId)` and records `openbotia_jobs_completed_total` / `openbotia_jobs_failed_total`.
6. Calls `coordinator.restoreDue()` at startup and every 15 seconds (`openbotia_jobs_recovered_total`).
7. Handles `SIGTERM`/`SIGINT` by closing the worker, queue, Redis, database and health server.

`foundationJobsManifest` declares module id `foundation-jobs`, one job `foundation.health-probe` (queue `timed`, `maxAttempts: 3`, handler `() => undefined`) and the `scheduled_jobs` data declaration. **This is the only job registered in `apps/jobs` today.** Module manifests declare additional jobs in `modules/administration/backups` (`backups.create`, `backups.restore` on queue `bulk`), `modules/automation/workflows` (`workflows.run` on queue `timed`) and `modules/security/security-audit` (`security_audit.run` on queue `maintenance`), but `apps/jobs/src/index.ts` does not register those manifests and the worker only consumes the `"timed"` queue.

`packages/core/src/jobs.ts` provides the reusable coordination layer:

- `JobCoordinator` schedules jobs through `JobStore.schedule` + `JobQueue.enqueue`, restores due jobs with `listDue` + `enqueue`, and executes jobs by claiming a 30-second lease, looking up the registered handler, and calling `complete` or `fail` with exponential retry delay (`min(60s, 1s * 2^(attempt-1))`).
- `JobDeclarationRegistry` detects duplicate job types across manifests.
- `MemoryJobStore` is the in-memory test implementation.

### 5.2 Media (`apps/media`)

`apps/media/src/index.ts` is a contract/library module with no runtime entry point or `start` script:

- Types: `MediaResourcePolicy`, `MediaWorkerJob`, `MediaWorkerResult`, `SandboxedMediaAdapter`, `MediaQueueConsumer`, `ObjectStoreAdapter`.
- `MEDIA_DEFAULT_RESOURCE_POLICY`: `maxWallTimeMs: 30_000`, `maxMemoryMiB: 512`, `maxInputBytes: 20 MiB`, `maxInputPixels: 40_000_000`, `maxFrames: 300`, `maxOutputBytes: 25 MiB`, `maxFlashHz: 3`.
- `validateWorkerJob` rejects inputs over byte/pixel/frame limits and rejects animated `pulse` output whose flash frequency exceeds the default cap.
- `MediaWorker` requires an adapter whose descriptor declares `network: "disabled"`, validates each job, claims/releases object-store keys, runs the adapter with an `AbortController` and wall-time timeout (calling `adapter.kill` on timeout), and rejects outputs over `maxOutputBytes`.
- `attachMediaWorker(queue, worker)` throws `"No media worker adapter is configured."` when the adapter supports no operations, otherwise calls `queue.consume("media", ...)`.

**No production `SandboxedMediaAdapter`, `MediaQueueConsumer` or `ObjectStoreAdapter` implementation exists in the repository.** `apps/media/test/worker.test.ts` exercises `MediaWorker` with in-test fake adapters. No other app or package imports `@openbotia/media`.

### 5.3 AI (`packages/ai`)

`packages/ai` provides provider-neutral primitives and no provider adapter:

- `AiGateway` (`packages/ai/src/gateway.ts`) requires a configured provider (otherwise throws `AiNotConfiguredError`), enforces server opt-in and member opt-out via `AiPrivacyPolicy`, filters opted-out messages, reserves/commits/releases quota through `AiUsageLedger`, and supports `complete`, `stream` and `countTokens`.
- `MissingAiProvider` (`packages/ai/src/provider.ts`) has `id: "not-configured"` and `configured: false`; calling it directly throws, and `AiProviderRegistry.require(id, feature)` throws `AiNotConfiguredError`. `defaultAiModels` lists `default: "claude-opus-5-5"`, `balanced: "claude-sonnet-5-5"`, `economy: "claude-haiku-5-5"`.
- `AiPrivacyPolicy` + `MemoryAiPrivacyStore` (`packages/ai/src/privacy.ts`): per-bot user opt-out and per-guild feature opt-in; `filterMessages` drops opted-out authors and marks messages `untrusted: true`.
- `MemoryAiUsageLedger` (`packages/ai/src/quota.ts`): UTC-day counters for per-user, per-guild, per-feature-resource and shared requests, plus an instance spend cap (`AiQuotaExceededError`, `AiSpendCapExceededError`).
- `TenantScopedMemory`, `assertTenantIdentity`, `tenantKey`, `assertSameTenant` (`packages/ai/src/tenant.ts`) enforce bot/guild/user boundaries (`AiTenantBoundaryError`).
- `evaluateAssistantRequest`, `requiresSecondConfirmation` and `assistantEvaluationCases` (`packages/ai/src/evaluation.ts`) classify direct harm, prompt injection and high-risk requests.
- Proposal schemas and tool definitions (`packages/ai/src/schemas.ts`): `propose_changes` and `propose_workflow`; proposals are validated data and never apply changes directly.
- Errors (`packages/ai/src/errors.ts`): `AiNotConfiguredError` (`ai_not_configured`), `AiPrivacyDeniedError`, `AiQuotaExceededError`, `AiSpendCapExceededError`, `AiProposalValidationError`, `AiTenantBoundaryError`.
- Migration `packages/ai/migrations/0001_ai_controls.sql` creates `ai_privacy_choices`, `ai_feature_controls`, `ai_daily_usage` and `ai_instance_daily_spend`; it is discovered by the migration runner as `ai/0001_ai_controls.sql`.

`modules/ai/assistant` and `modules/ai/ai-chatbot` import `@openbotia/ai`; their command handlers check for a configured service and return an "AI is not configured" style message (or catch `AiNotConfiguredError`) when no provider/service is supplied. `packages/ai/README.md` states the same: no provider adapter or credential is included, and features fail with `AiNotConfiguredError` until an operator supplies a configured provider.

### 5.4 Cluster (`packages/cluster`)

`packages/cluster` contains deployment-independent calculations:

- `shardIdsForWorker(shardCount, workerCount, workerIndex)` returns the contiguous shard range for a worker and validates `workerCount <= shardCount` and `workerIndex < workerCount`.
- `shardForGuild(guildId, shardCount)` computes `(BigInt(guildId) >> 22n) % shardCount`.
- `loadShardWorkerConfig(environment)` reads `OPENBOTIA_CLUSTER_ENABLED`, `OPENBOTIA_SHARD_COUNT` (fallback `SHARD_COUNT`), `OPENBOTIA_SHARD_WORKER_COUNT` (fallback `SHARD_WORKER_COUNT`), `OPENBOTIA_SHARD_WORKER_INDEX` (fallback `SHARD_WORKER_INDEX`, otherwise the StatefulSet ordinal parsed from `HOSTNAME` when cluster mode is enabled).
- `planStagedRollout(workerCount, canaryWorkers, batchSize)` returns `{ updatedWorkers, partition }` steps; `stableCanaryWorkerIds(workerCount, canaryWorkers)` returns the last `canaryWorkers` worker indices.

The Helm chart injects the cluster environment variables and its StatefulSet entrypoint derives `OPENBOTIA_SHARD_WORKER_INDEX` from the pod ordinal and sets `REGISTER_SLASH_COMMANDS=false` for non-zero ordinals. However, **no application or package imports `@openbotia/cluster` today**; `apps/bot/src/index.ts` does not yet use it to configure the Discord client. `packages/cluster/README.md` calls this out as remaining root integration. `packages/cluster` is referenced directly from the root `tsconfig.json` and has tests in `packages/cluster/test/cluster.test.ts`.

### 5.5 Other shared packages

- `packages/core` also provides `EventBus` (ordered module event dispatch with failure reporting), `PrivacyCoordinator` (export/erase across module data declarations), `EntitlementService` + `MemoryEntitlementGrantStore`, `HealthRegistry`, `MetricsRegistry` (Prometheus text rendering), `CacheInvalidationBus`/`RedisInvalidationTransport`/`MemoryInvalidationTransport`, `authorizeCommand`, `checkHierarchy`, `assertRoleGrants`, `parseDuration`, and the `Memory*` stores. Of these, `CommandRegistry`, `SettingsRegistry`, `HealthRegistry`, `MetricsRegistry`, `authorizeCommand`, `checkHierarchy`, `JobCoordinator`, `JobDeclarationRegistry`, `Postgres*` stores and `workerHealthHandler` are wired into apps; `EventBus`, `PrivacyCoordinator`, `EntitlementService`, `CacheInvalidationBus`/`RedisInvalidationTransport` and `Memory*` stores are currently used by tests/library consumers rather than app entry points.
- `packages/discord` also provides `buildSlashCommands`, `resolvePermission`, `canRunCommand`, `commandPermissionDecision`, `missingBotPermissions`, `discordMemberHierarchy`, `discordRoleHierarchy`, `permissionPrincipal`, `discordRoleGrantReader`, `safeDiscordWrite`, `safeMessagePayload`, `safeSendMessage`, `safeEditMessage`, `safeDeleteMessage`, `validateWebhookIdentity`, `safeWebhookSend`, `safeWebhookEdit`, `ManagedWebhookPool` and `HardenedUrlFetcher` (SSRF-safe HTTP fetcher with public-address checks, redirect/size/timeout limits and retries). `ManagedWebhookPool` and the URL-safety helpers (`isPrivateAddress`, `validatePublicUrl`) are tested in `packages/discord/test/foundations.test.ts`; `HardenedUrlFetcher` and `ManagedWebhookPool` are exported from `packages/discord` but are not imported by app entry points today.
- `packages/scripting` provides `renderScript`, `validateScript`, `evaluateConditionals`, `protectVariables` and the rendered message types. It supports classic embeds (`{embed}`, `{title}`, `{description}`, `{field}`, `{button}`, `{delete}`, etc.) and Components V2 (`{cv2}` with `{container}`, `{section}`, `{text}`, `{separator}`, `{gallery}`, `{actionrow}`, `{button}`, `{select}`, `{option}`), conditionals (`{if}`, `{elseif}`, `{else}`, `{/if}`), variable formatting and mention sanitization. It is used by `modules/automation/custom-scripts`, `modules/automation/webhooks`, `modules/messaging/embeds`, `modules/messaging/system-messages` and `modules/messaging/tags`.
- `packages/testkit` provides `MockDiscordModel`, `MockGateway`, `MockRest`, `ManualClock`, `createHierarchyScenario` and `DiscordTestHarness`. It has its own test (`packages/testkit/test/harness.test.ts`) and is not imported by other packages or apps today.
- `packages/catalog` is the single aggregation point for the 68 catalogued module manifests; `packages/catalog/test/catalog.test.ts` and `packages/catalog/test/server-modules.test.ts` verify catalog registration, setting defaults, events and slash-tree constraints.

## 6. Current status and known stubs (cross-checked against README)

The README's "Current status and known stubs" section matches the code as follows:

| README statement                                                                                                                                                                                               | Code evidence                                                                                                                                                                                                                                                                                                                                                                                                                    | Notes                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| The workspace compiles 70 modules.                                                                                                                                                                             | 70 directories under `modules/<category>/<name>/`; root `tsconfig.json` references `setup-onboarding` and `persona`, and `packages/catalog` references the other 68.                                                                                                                                                                                                                                                             | Confirmed.                                                                                                           |
| The catalog and migration discovery skip `modules/administration/setup-onboarding` and `modules/branding/persona`.                                                                                             | `packages/catalog/src/index.ts` registers 68 manifests; `packages/db/src/migrations.ts` has `skipped = new Set(["persona", "setup-onboarding"])`; `packages/db/test/migrations.test.ts` asserts neither appears in the plan.                                                                                                                                                                                                     | Confirmed. Both modules remain in the tree and are compiled.                                                         |
| `apps/api/src/runtime.ts` wires `Unavailable*` services for tickets, giveaways, setup, leaderboards and API keys.                                                                                              | `apps/api/src/runtime.ts` constructs `UnavailableTicketService`, `UnavailableGiveawayService`, `UnavailableSetupService`, `UnavailableLeaderboardService` and `UnavailableApiKeyStore` from `apps/api/src/services/contracts.ts`.                                                                                                                                                                                                | Confirmed.                                                                                                           |
| Session storage, OAuth flow storage, the token vault and guild authorization stay unavailable until the matching configuration is present.                                                                     | `apps/api/src/runtime.ts` selects `MemorySessionStore` only for `SESSION_STORE=memory`, `MemoryOAuthFlowStore` only when the session store is memory, `AesGcmTokenVault` only with `TOKEN_VAULT_KEY`, `DiscordHttpOAuthClient` only with `DISCORD_CLIENT_ID` + `DISCORD_CLIENT_SECRET`, and `DiscordGuildAuthorizationProvider` only when OAuth is configured; otherwise the `Unavailable*` classes in `apps/api/src/security/`. | Confirmed. There is no persistent session store implementation in the repository yet.                                |
| Settings can use PostgreSQL when `DATABASE_URL` is set.                                                                                                                                                        | `apps/api/src/runtime.ts` builds `SettingsRegistry` + `PostgresSettingsStore` + `CoreSettingsService` when `DATABASE_URL` is set; otherwise `UnavailableSettingsService`.                                                                                                                                                                                                                                                        | Confirmed. `DISCORD_APPLICATION_ID` is required when `DATABASE_URL` is set.                                          |
| `apps/media` defines the worker, queue and object-store contracts; no production `SandboxedMediaAdapter` is configured.                                                                                        | `apps/media/src/index.ts` defines the interfaces and `MediaWorker`; `apps/media/test/worker.test.ts` uses fake adapters; no other package imports `@openbotia/media`.                                                                                                                                                                                                                                                            | Confirmed. `apps/media` has no runtime entry point or `start` script.                                                |
| `packages/ai` provides provider-neutral primitives and `MissingAiProvider`; no provider adapter is included, so AI features fail with `AiNotConfiguredError` until an operator supplies a configured provider. | `packages/ai/src/provider.ts` defines `MissingAiProvider` and `AiProviderRegistry`; `packages/ai/src/gateway.ts` throws `AiNotConfiguredError` when no configured provider is supplied; `packages/ai/README.md` states the same.                                                                                                                                                                                                 | Confirmed.                                                                                                           |
| `apps/jobs` currently registers only the `foundation.health-probe` job.                                                                                                                                        | `apps/jobs/src/index.ts` registers only `foundationJobsManifest`; `apps/jobs/src/job-manifest.ts` declares only `foundation.health-probe`.                                                                                                                                                                                                                                                                                       | Confirmed. Module job declarations in `backups`, `workflows` and `security-audit` are not registered by `apps/jobs`. |
| Docker Compose starts PostgreSQL, Redis, `migrate`, `bot` and `jobs`; API and web are previewed with local commands.                                                                                           | `deploy/compose.yaml` defines exactly those five services; `deploy/Dockerfile` has `migrate`, `bot` and `jobs` targets; README documents `pnpm dev:api` and `pnpm dev:web`.                                                                                                                                                                                                                                                      | Confirmed.                                                                                                           |

Additional gaps visible in the code today:

- `apps/bot/src/index.ts` does not pass the optional `DiscordRuntime` hooks (`moduleEnabled`, `commandEnabled`, `fakePermissions`, `entitlements`, `resolveSpecialGate`, `entitlementCurrent`, `botOperatorIds`) and does not instantiate `EventBus`, so module enablement, fake permissions, entitlements and module event handlers are not active in the bot process yet.
- `packages/cluster` is not imported by `apps/bot` or any other app; Helm injects the environment variables, but the bot entry point does not consume them yet.
- `apps/api` has no persistent session store, API key store, ticket service, giveaway service, setup service or leaderboard service implementation; routes backed by the unavailable services return 503 `capability_unavailable` until implementations are supplied.
- `CoreSettingsService` rejects non-guild setting scopes, sensitive setting writes and audit `reason` input.
- `ProductionStatusService` reports `not_configured` for unavailable components and always returns an empty incident list.
- `apps/media` has no queue consumer, object store or sandbox adapter implementation.
- `packages/testkit`, `HardenedUrlFetcher`, `ManagedWebhookPool`, `EventBus`, `PrivacyCoordinator`, `EntitlementService` and `CacheInvalidationBus`/`RedisInvalidationTransport` are library primitives with tests but are not wired into app entry points.

## 7. Deployment

```mermaid
flowchart LR
  subgraph Compose["Docker Compose: deploy/compose.yaml"]
    PG[("postgres:17-alpine<br/>volume postgres-data")]
    RD[("redis:7-alpine<br/>appendonly, volume redis-data")]
    MIG["migrate<br/>Dockerfile target migrate<br/>node packages/db/dist/migrate.js"]
    BOT["bot<br/>Dockerfile target bot<br/>node apps/bot/dist/index.js<br/>:8080 /readyz"]
    JOBS["jobs<br/>Dockerfile target jobs<br/>node apps/jobs/dist/index.js<br/>:8081 /readyz"]
    MIG -->|"depends_on: service_healthy"| PG
    BOT -->|"depends_on: service_completed_successfully"| MIG
    JOBS -->|"depends_on: service_completed_successfully"| MIG
    JOBS -->|"depends_on: service_healthy"| RD
    BOT --> PG
    JOBS --> PG
    JOBS --> RD
  end

  subgraph Helm["Kubernetes / Helm: deploy/helm/openbotia"]
    MJ["migration Job hook<br/>post-install on install<br/>pre-upgrade on upgrade"]
    BD["bot Deployment<br/>(default, 1 replica)"]
    BS["bot StatefulSet<br/>(cluster mode, shards/workers)"]
    JD["jobs Deployment<br/>+ optional HPA"]
    SVC["Services<br/>bot :8080, jobs :8081"]
    CFG["ConfigMap"]
    SEC["Secret<br/>existingSecret or secrets.create"]
    EXT[("Operator-managed<br/>PostgreSQL / Redis")]
    MJ --> EXT
    BD --> EXT
    BS --> EXT
    JD --> EXT
    CFG --> BD
    CFG --> BS
    CFG --> JD
    SEC --> BD
    SEC --> BS
    SEC --> JD
    SEC --> MJ
    SVC --> BD
    SVC --> BS
    SVC --> JD
  end

  subgraph Local["Local preview (not in Compose)"]
    API["apps/api<br/>Fastify :4000"]
    WEB["apps/web<br/>Next.js :3000"]
    WEB -->|"NEXT_PUBLIC_API_URL"| API
    API --> PG
  end

  DISCORD["Discord API / Gateway"] <--> BOT
  DISCORD <--> BD
  DISCORD <--> BS
```

### 7.1 Docker Compose and Dockerfile

The root `compose.yaml` is a one-line include of `deploy/compose.yaml`. `deploy/compose.yaml` defines:

| Service    | Image / build                                         | Key configuration                                                                                                                                      | Dependencies / health                                                                                                                                                      |
| ---------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `postgres` | `postgres:17-alpine`                                  | `POSTGRES_DB`/`POSTGRES_USER`/`POSTGRES_PASSWORD` (defaults `openbotia`/`openbotia`/`change-me`), volume `postgres-data`                               | `pg_isready` healthcheck (5s interval, 12 retries)                                                                                                                         |
| `redis`    | `redis:7-alpine`                                      | `redis-server --appendonly yes`, volume `redis-data`                                                                                                   | `redis-cli ping` healthcheck (5s interval, 12 retries)                                                                                                                     |
| `migrate`  | build `..` with `deploy/Dockerfile`, target `migrate` | `DATABASE_URL` from the shared `x-database` anchor                                                                                                     | `depends_on: postgres` (healthy), `restart: "no"`                                                                                                                          |
| `bot`      | target `bot`                                          | `DATABASE_URL`, `DISCORD_APPLICATION_ID`, `DISCORD_TOKEN`, `REGISTER_SLASH_COMMANDS`, `BOT_NAME`, `OPENBOTIA_VERSION`, `LOG_LEVEL`, `HEALTH_PORT=8080` | `depends_on: migrate` (completed successfully); publishes `${HEALTH_PORT:-8080}:8080`; healthcheck fetches `/readyz`; `restart: unless-stopped`                            |
| `jobs`     | target `jobs`                                         | `DATABASE_URL`, `REDIS_URL=redis://redis:6379`, `LOG_LEVEL`, `HEALTH_PORT=8081`                                                                        | `depends_on: migrate` (completed successfully) and `redis` (healthy); publishes `${JOBS_HEALTH_PORT:-8081}:8081`; healthcheck fetches `/readyz`; `restart: unless-stopped` |

`.env.example` documents `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DISCORD_TOKEN`, `DISCORD_APPLICATION_ID`, `BOT_NAME`, `REGISTER_SLASH_COMMANDS`, `HEALTH_PORT`, `JOBS_HEALTH_PORT`, `LOG_LEVEL` and `OPENBOTIA_VERSION`. The API and web app are not Compose services; README previews them with `pnpm dev:api` and `pnpm dev:web` (with `NEXT_PUBLIC_API_URL=http://127.0.0.1:4000`).

`deploy/Dockerfile` is a multi-stage build:

- `build`: `node:24-bookworm-slim`, installs `pnpm@12.30.1` globally, copies the repository, runs `pnpm install --frozen-lockfile`, `pnpm build` and `pnpm prune --prod`.
- `runtime`: `node:24-bookworm-slim`, `NODE_ENV=production`, copies `/workspace` to `/app`.
- Targets: `migrate` (`node packages/db/dist/migrate.js`), `bot` (`node apps/bot/dist/index.js`, `EXPOSE 8080`) and `jobs` (`node apps/jobs/dist/index.js`, `EXPOSE 8081`). There are no Dockerfile targets for `api`, `web` or `media`.

### 7.2 Helm chart

`deploy/helm/openbotia` is a Helm chart with `apiVersion: v2` (`Chart.yaml`: `openbotia`, version `0.1.0`, appVersion `0.0.1`, `kubeVersion: ">=1.29.0-0"`). PostgreSQL, Redis and other high-scale services remain operator-managed; the chart never supplies connection strings or bot credentials.

**Values defaults (`values.yaml`):** `bot.enabled: true`, `bot.replicaCount: 1`, `bot.cluster.enabled: false` (`shards: 1`, `workers: 1`, `rollout.partition: 0`), `jobs.enabled: true`, `jobs.replicaCount: 1`, `jobs.autoscaling.enabled: false`, `migration.enabled: true`, `database.readReplica.enabled: false`, `upgrade.verify.enabled: false`, `networkPolicy.enabled: false`, `tests.enabled: true`, `secrets.existingSecret: ""`, `secrets.create: false`, and empty secret values. Pods default to non-root UID/GID 1000, `seccompProfile: RuntimeDefault`, no privilege escalation, dropped capabilities and a read-only root filesystem. `values.schema.json` validates the main value shapes.

**Templates (`deploy/helm/openbotia/templates/`):**

| Template                     | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bot-deployment.yaml`        | Rendered when `bot.enabled` and not `bot.cluster.enabled`. RollingUpdate with `maxUnavailable: 0`, `maxSurge: 1`; readiness `/readyz`, liveness `/healthz`; sets `HEALTH_PORT` and cluster env vars `false`/`1`/`1`/`0`; env from ConfigMap + optional Secret.                                                                                                                                                                                                             |
| `bot-statefulset.yaml`       | Rendered when `bot.enabled` and `bot.cluster.enabled`. `replicas: bot.cluster.workers`, `podManagementPolicy: Parallel`, RollingUpdate `partition: bot.cluster.rollout.partition`; entrypoint derives the ordinal from `HOSTNAME`, exports `OPENBOTIA_SHARD_WORKER_INDEX`, sets `REGISTER_SLASH_COMMANDS=false` for ordinal != 0, and execs `node apps/bot/dist/index.js`; startup/readiness/liveness probes; optional pod anti-affinity when `spreadAcrossNodes` is true. |
| `bot-service.yaml`           | ClusterIP service on `bot.service.port` (8080); in cluster mode becomes headless (`clusterIP: None`, `publishNotReadyAddresses: true`).                                                                                                                                                                                                                                                                                                                                    |
| `bot-pdb.yaml`               | Optional PodDisruptionBudget (`bot.podDisruptionBudget.enabled`).                                                                                                                                                                                                                                                                                                                                                                                                          |
| `jobs-deployment.yaml`       | Rendered when `jobs.enabled`; replicas unless `jobs.autoscaling.enabled`; readiness `/readyz`, liveness `/healthz`; env from ConfigMap + optional Secret.                                                                                                                                                                                                                                                                                                                  |
| `jobs-service.yaml`          | ClusterIP service on `jobs.service.port` (8081).                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `jobs-hpa.yaml`              | Optional `autoscaling/v2` HPA on CPU utilization (`jobs.autoscaling`).                                                                                                                                                                                                                                                                                                                                                                                                     |
| `jobs-pdb.yaml`              | Optional PodDisruptionBudget (`jobs.podDisruptionBudget.enabled`).                                                                                                                                                                                                                                                                                                                                                                                                         |
| `migration-job.yaml`         | Helm hook Job: `post-install` on install, `pre-upgrade` on upgrade, weight `-10`, delete policy `before-hook-creation,hook-succeeded`; image suffix `migrate`; env from Secret only. `NOTES.txt` summarizes this as a pre-install/pre-upgrade hook.                                                                                                                                                                                                                        |
| `configmap.yaml`             | `BOT_NAME`, `LOG_LEVEL`, `REGISTER_SLASH_COMMANDS`, `OPENBOTIA_VERSION` (defaults to chart appVersion) and optional `DISCORD_APPLICATION_ID`.                                                                                                                                                                                                                                                                                                                              |
| `secret.yaml`                | Rendered only when `secrets.create` is true; keys `DISCORD_TOKEN`, `DATABASE_URL`, `REDIS_URL` and optional `DATABASE_READ_REPLICA_URL`.                                                                                                                                                                                                                                                                                                                                   |
| `networkpolicy.yaml`         | Optional NetworkPolicy (`networkPolicy.enabled`): ingress from pods with the same selector on the bot/jobs health ports; egress allowed.                                                                                                                                                                                                                                                                                                                                   |
| `post-upgrade-verify.yaml`   | Optional post-install/post-upgrade Job (`upgrade.verify.enabled`) that fetches `http://<fullname>-bot:<bot.service.port>/readyz`.                                                                                                                                                                                                                                                                                                                                          |
| `serviceaccount.yaml`        | Optional ServiceAccount (`serviceAccount.create: true`, `automount: false`).                                                                                                                                                                                                                                                                                                                                                                                               |
| `tests/test-connection.yaml` | Helm test hook Pod that fetches the bot `/readyz` endpoint.                                                                                                                                                                                                                                                                                                                                                                                                                |
| `_helpers.tpl`               | Naming, labels, image resolution, envFrom helpers and validation: non-cluster `bot.replicaCount` must be 1; cluster `workers <= shards`; `rollout.partition <= workers`; cluster mode requires `bot.service.type: ClusterIP`; `secrets.create` and `secrets.existingSecret` are mutually exclusive; read replicas require an existing secret or `secrets.readReplicaUrl`.                                                                                                  |
| `NOTES.txt`                  | Post-install notes about worker count, required secret keys and the migration/partition behavior.                                                                                                                                                                                                                                                                                                                                                                          |

Examples: `examples/cluster-values.yaml` (cluster enabled, 64 shards, 8 workers, partition 7, PDBs, jobs autoscaling 3–12, verify enabled) and `examples/read-replica-values.yaml` (read replica enabled, PDB enabled, 2 job replicas). `deploy/helm/openbotia/README.md` documents secrets, cluster mode, staged rolling upgrades, generated-asset checks and the note that the current bot entry point does not yet consume `@openbotia/cluster`.

`deploy/helm/test/assets.test.mjs` (run by `pnpm helm:test` / `pnpm --filter @openbotia/helm-assets test`) checks the expected chart files, that values/examples contain no runtime secrets, that migration/rollout/readiness gates exist in templates, that Helm directives are balanced, and (when `helm` is installed) runs `helm lint` and `helm template` for the default, cluster and read-replica values; it skips the Helm commands when `helm` is not installed.

### 7.3 CI

`.github/workflows/ci.yml` runs on pull requests and pushes to `main` with `contents: read` permissions. The `check` job on `ubuntu-latest`:

1. Checks out the repository.
2. Installs pnpm `12.30.1` and Node.js `24` with pnpm caching.
3. Runs `pnpm install --frozen-lockfile`.
4. Runs `docker compose --env-file .env.example config --quiet`.
5. Runs `pnpm check`.
6. Runs `pnpm --filter @openbotia/web-app build`.

## 8. Testing and verification

### 8.1 Vitest

The root `vitest.config.ts` runs in the `node` environment with `fsModuleCache: false`, includes `**/*.test.ts`, excludes `**/dist/**` and `**/node_modules/**`, and enables v8 coverage. It aliases `@openbotia/core`, `@openbotia/db`, `@openbotia/discord`, `@openbotia/i18n`, `@openbotia/info` and `@openbotia/scripting` directly to their `src/index.ts` files.

Per-package Vitest configs exist for `apps/api`, `apps/web`, `packages/catalog`, `packages/sdk` and `packages/web`; each sets `root` to the package directory and includes `test/**/*.test.ts`. Package `test` scripts run `vitest run test` or `vitest run --config vitest.config.ts`.

Test layout:

- **Modules:** all 70 modules have a `test/` directory with at least one `*.test.ts` file (71 module test files; `modules/utilities/afk/test/` has both `afk.test.ts` and `service.test.ts`). Run a category or module with `pnpm test modules/security` or `pnpm test modules/security/antiraid`.
- **Apps:** `apps/api/test/` (`api.test.ts`, `manifest.test.ts`, `security.test.ts`, plus `test-helpers.ts`), `apps/bot/test/` (`commands.test.ts`, `health.test.ts`), `apps/jobs/test/health.test.ts`, `apps/media/test/worker.test.ts`, `apps/web/test/embed.test.ts`.
- **Packages:** `packages/ai/test/ai.test.ts`, `packages/catalog/test/` (`catalog.test.ts`, `server-modules.test.ts`), `packages/cluster/test/cluster.test.ts`, `packages/core/test/core.test.ts`, `packages/db/test/migrations.test.ts`, `packages/discord/test/foundations.test.ts`, `packages/i18n/test/translator.test.ts`, `packages/scripting/test/renderer.test.ts`, `packages/sdk/test/client.test.ts`, `packages/testkit/test/harness.test.ts`, `packages/web/test/manifest.test.ts`.

`packages/db/test/migrations.test.ts` uses `@electric-sql/pglite` (an in-memory PostgreSQL-compatible engine) to install the entire migration plan and re-run it idempotently, in addition to unit-testing checksum, rollback, advisory-lock and legacy-name behavior. `apps/api/test/` uses Fastify's `app.inject()` with test helpers and fake services; `apps/bot/test/commands.test.ts` builds the full catalog slash tree with `buildSlashCommands` and verifies config command routing.

### 8.2 `pnpm check` and Node tool tests

`pnpm check` runs, in order:

1. `pnpm format:check` (`prettier --check .`)
2. `pnpm lint` (`eslint .`; type-aware rules include `consistent-type-imports` and `no-floating-promises` for app/package/module source files)
3. `pnpm typecheck` (`tsc -b --pretty false`)
4. `pnpm typecheck:tests` (`tsc -p tsconfig.tests.json --pretty false`)
5. `pnpm test:all` → `pnpm test` (Vitest) and `pnpm test:node-tools`

`pnpm test:node-tools` runs three Node test suites:

- `node --test tools/repository.test.mjs`:
  - checks that local Markdown links in `README.md`, `{apps,packages,tools}/*/README.md`, `modules/*/*/README.md` and `deploy/helm/openbotia/README.md` resolve to existing files;
  - checks that the root `tsconfig.json` project-reference graph reaches every `{apps,packages}/*/tsconfig.json` and `modules/*/*/tsconfig.json`.
- `pnpm --filter @openbotia/load-tools test` (`node --test test/*.test.mjs`): load harness tests.
- `pnpm --filter @openbotia/helm-assets test` (`node --test test/assets.test.mjs`): Helm chart asset tests.

### 8.3 Load tool (`tools/load`)

`tools/load` is a dependency-free Node harness (`@openbotia/load-tools`) that generates deterministic Discord-like event traffic or replays newline-delimited JSON captures, and measures bounded backlog, drop rate, achieved events per second and command/event latency.

- CLI: `node tools/load/src/cli.mjs --profile profiles/smoke.json` (or `pnpm load:smoke` / `pnpm --filter @openbotia/load-tools smoke`). Options: `--profile <path>` (resolved from `tools/load`), `--events <ndjson>` (replay), `--target <url>` (POST events to an HTTP endpoint), `--token-env <NAME>` (optional bearer token from an environment variable), `--output <path>` (write the JSON report). The CLI exits non-zero when any profile threshold fails.
- Profiles: `profiles/smoke.json` (2 seconds, 100 events/s, 4 shards, 1 worker, 10,000 guilds, concurrency 32, max queue depth 1,000, command every 10 events) and `profiles/cluster.json` (60 seconds, 5,000 events/s, 176 shards, 16 workers, 100,000 guilds, concurrency 512, max queue depth 20,000, command every 12 events). Each profile defines thresholds for command p95, event p99, dropped events, drop rate, throughput ratio and max backlog; `validateProfile` rejects invalid values and `workers > shards`.
- Events: generated events have `schemaVersion: 1`, `sequence`, `kind` (`command`, `messageCreate` or `memberJoin`), `shardId`, `guildId`, `channelId`, `occurredAt`, and for commands `command` (`info ping` / `info version`) and `transport: "slash"`. Replay files contain one JSON event per line with `kind` and non-negative integer `shardId` (see `tools/load/test/events.ndjson`).
- Runner: `runLoadTest` drives a bounded `WorkPool` (concurrency + max queue depth), drops new events when the queue is full, computes latency summaries and checks thresholds. In local mode the processor only sleeps; with `--target` it POSTs each event as JSON to the target URL (`tools/load/src/http.mjs`). The README notes the target must be wired to an app-local test-only handler and must never forward synthetic events to Discord.
- Report: `tools/load/report.schema.json` describes the report (`schemaVersion: 1`, `profile`, `scale`, `events`, `latency`, `passed`, `checks`, plus optional `durationSeconds`; the runner also emits `sampleFailures` and `generatedAt`); `tools/load/generated/smoke-report.json` is a checked-in example report.
- Tests: `tools/load/test/load.test.mjs` covers NDJSON replay, bounded-queue drops, unsafe scale rejection and the report schema.

## 9. Related documentation

- `README.md`: quick start, current status and known stubs, local preview commands.
- `deploy/helm/openbotia/README.md`: Helm secrets, cluster mode, staged rolling upgrades and asset checks.
- `tools/load/README.md`: load harness usage, profiles and capture format.
- `packages/ai/README.md`: AI policy assumptions and provider-neutral design.
- `packages/cluster/README.md`: cluster environment variables and shard assignment.
