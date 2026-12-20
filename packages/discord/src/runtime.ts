import { Client, Events, GuildMember, GatewayIntentBits } from "discord.js";
import type { ChatInputCommandInteraction, Message, Snowflake } from "discord.js";

import type {
  MetricsRegistry,
  EntitlementService,
  CommandContext,
  CommandDefinition,
  CommandRegistry,
  FakePermissionStore,
  SettingsRegistry,
  SettingsTarget,
  SpecialPermissionGate,
  TextTranslator,
} from "@openbotia/core";
import {
  authorizeCommand,
  CommandInputError,
  formatCommandUsage,
  parseDuration,
} from "@openbotia/core";

import {
  discordMemberHierarchy,
  discordRoleHierarchy,
  missingBotPermissions,
  permissionPrincipal,
} from "./permissions.js";
import { buildSlashCommands } from "./slash-commands.js";
import { safeDiscordWrite } from "./writes.js";

export interface DiscordLogger {
  info(message: string, context?: Readonly<Record<string, unknown>>): void;
  warn(message: string, context?: Readonly<Record<string, unknown>>): void;
  error(message: string, context?: Readonly<Record<string, unknown>>): void;
}

export interface DiscordRuntimeOptions {
  commands: CommandRegistry;
  settings: SettingsRegistry;
  translator: TextTranslator;
  botId: string;
  version: string;
  logger: DiscordLogger;
  token?: string;
  registerCommands?: boolean;
  fakePermissions?: FakePermissionStore;
  entitlements?: EntitlementService;
  metrics?: MetricsRegistry;
  botOperatorIds?: ReadonlySet<string>;
  moduleEnabled?: (moduleId: string, guildId: string) => boolean | Promise<boolean>;
  commandEnabled?: (
    command: CommandDefinition,
    guildId: string,
    channelId: string,
  ) => boolean | Promise<boolean>;
  resolveSpecialGate?: (
    gate: SpecialPermissionGate,
    member: GuildMember,
  ) => boolean | Promise<boolean>;
  entitlementCurrent?: (key: string, botId: string, guildId: string) => number | Promise<number>;
}

interface CooldownEntry {
  actorId: Snowflake;
  commandPath: string;
  expiresAt: number;
}

export class DiscordRuntime {
  readonly client: Client;
  private readonly cooldowns = new Map<string, CooldownEntry>();
  private readonly options: DiscordRuntimeOptions;
  private ready = false;

  constructor(options: DiscordRuntimeOptions) {
    this.options = options;
    this.client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
      ],
      allowedMentions: { parse: [], repliedUser: true },
    });
  }

  async start(): Promise<void> {
    if (!this.options.token) {
      this.options.logger.warn("DISCORD_TOKEN is not set; bot gateway startup is disabled.");
      return;
    }

    this.client.once(Events.ClientReady, (client) => {
      void this.onReady(client).catch((error: unknown) => {
        this.reportUnexpected(error, { event: "ready" });
      });
    });
    this.client.on(Events.MessageCreate, (message) => {
      void this.handleMessage(message).catch((error: unknown) => {
        this.reportUnexpected(error, {
          transport: "prefix",
          guildId: message.guildId ?? undefined,
          channelId: message.channelId,
        });
      });
    });
    this.client.on(Events.InteractionCreate, (interaction) => {
      if (!interaction.isChatInputCommand()) {
        return;
      }
      void this.handleSlash(interaction).catch((error: unknown) => {
        this.reportUnexpected(error, {
          transport: "slash",
          guildId: interaction.guildId ?? undefined,
          channelId: interaction.channelId,
        });
      });
    });
    this.client.on(Events.Error, (error) => {
      this.ready = false;
      this.options.logger.error("Discord gateway emitted an error.", {
        error: error.message,
      });
    });
    this.client.on(Events.ShardDisconnect, (event, shardId) => {
      this.ready = false;
      this.options.logger.warn("Discord shard disconnected.", {
        shardId,
        code: event.code,
      });
    });

    await this.client.login(this.options.token);
  }

  private async onReady(client: Client<true>): Promise<void> {
    this.ready = true;
    this.options.logger.info("Discord gateway is ready.", {
      applicationId: client.application.id,
    });
    if (this.options.registerCommands !== false) {
      const payload = buildSlashCommands(
        this.options.commands.slashCommands(this.options.translator),
      );
      await client.application.commands.set(payload);
      this.options.logger.info("Slash commands registered.", {
        commandCount: payload.length,
      });
    }
  }

  async stop(): Promise<void> {
    this.ready = false;
    await this.client.destroy();
  }

  isReady(): boolean {
    return this.ready;
  }

  private async handleMessage(message: Message): Promise<void> {
    if (message.author.bot || message.guild === null) {
      return;
    }

    const target = this.target(message.guild.id);
    const prefix = await this.options.settings.get<string>(target, "info.prefix");
    const mention = this.client.user ? `<@${this.client.user.id}>` : "";
    const nickMention = this.client.user ? `<@!${this.client.user.id}>` : "";
    let input: string;
    if (message.content === mention || message.content === nickMention) {
      await safeDiscordWrite(() =>
        message.reply({
          content: `The current prefix is \`${prefix}\`.`,
          allowedMentions: { parse: [], repliedUser: false },
        }),
      );
      return;
    }
    if (message.content.startsWith(prefix)) {
      input = message.content.slice(prefix.length).trim();
    } else if (this.client.user && message.mentions.has(this.client.user)) {
      input = message.content.replace(mention, "").replace(nickMention, "").trim();
    } else {
      return;
    }

    try {
      const parsed = this.options.commands.parsePrefix(input);
      if (!parsed) {
        return;
      }
      const result = await this.execute(
        parsed.command,
        {
          botId: this.options.botId,
          guildId: message.guild.id,
          channelId: message.channelId,
          actorId: message.author.id,
          transport: "prefix",
          args: parsed.args,
          flags: parsed.flags,
          services: {
            translator: this.options.translator,
            settings: this.options.settings,
            version: this.options.version,
            latency: this.client.ws.ping,
          },
          locale: await this.options.settings.get<string>(target, "info.language"),
        },
        message.member,
      );
      if (result) {
        await safeDiscordWrite(() =>
          message.reply({
            content: result.content,
            allowedMentions: { parse: [], repliedUser: false },
          }),
        );
      }
    } catch (error) {
      await this.replyToPrefixError(message, error);
    }
  }

  private async handleSlash(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild || !interaction.guildId) {
      await interaction.reply({
        content: "Commands are only available in servers.",
        ephemeral: true,
      });
      return;
    }
    const subcommandGroup = interaction.options.getSubcommandGroup(false);
    const subcommand = interaction.options.getSubcommand(false);
    const path = [
      interaction.commandName,
      ...(subcommandGroup ? [subcommandGroup] : []),
      ...(subcommand ? [subcommand] : []),
    ];
    const command = this.options.commands.findSlash(
      path,
      interaction.commandName === "config" ? interaction.options.getString("module") : null,
    );
    if (!command) {
      await interaction.reply({ content: "This command is not registered.", ephemeral: true });
      return;
    }

    try {
      await interaction.deferReply({ ephemeral: true });
      const args: Record<string, unknown> = {};
      const flags: Record<string, unknown> = {};
      for (const definition of command.arguments ?? []) {
        const value = this.readSlashOption(interaction, definition.name, definition.type);
        if (value !== null) {
          args[definition.name] = value;
        }
      }
      for (const definition of command.flags ?? []) {
        const value = this.readSlashOption(interaction, definition.name, definition.type);
        if (value !== null) {
          flags[definition.name] = value;
        } else if (definition.defaultValue !== undefined) {
          flags[definition.name] = definition.defaultValue;
        }
      }
      const result = await this.execute(
        command,
        {
          botId: this.options.botId,
          guildId: interaction.guildId,
          channelId: interaction.channelId,
          actorId: interaction.user.id,
          transport: "slash",
          args,
          flags,
          services: {
            translator: this.options.translator,
            settings: this.options.settings,
            version: this.options.version,
            latency: this.client.ws.ping,
          },
          locale: interaction.locale,
        },
        interaction.member instanceof GuildMember
          ? interaction.member
          : await interaction.guild.members.fetch(interaction.user.id),
      );
      if (result) {
        await safeDiscordWrite(() =>
          interaction.editReply({
            content: result.content,
            allowedMentions: { parse: [], repliedUser: false },
          }),
        );
      }
    } catch (error) {
      const message =
        error instanceof CommandInputError
          ? `${error.message} Use: ${formatCommandUsage(command)}`
          : "The command could not be completed.";
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ content: message });
      } else {
        await interaction.reply({ content: message, ephemeral: true });
      }
    }
  }

  private async execute(
    command: CommandDefinition,
    context: CommandContext,
    member: GuildMember | null,
  ) {
    const started = Date.now();
    this.options.metrics?.increment("openbotia_discord_commands_total", 1, {
      transport: context.transport,
      command: command.path.join("_"),
    });
    if (command.scope === "dm") {
      throw new Error(`Command "${command.path.join(" ")}" is not allowed in servers.`);
    }
    if (!member) {
      throw new Error("This command is only available in servers.");
    }

    const moduleId = this.options.commands.moduleFor(command);
    const action = command.path.join(" ");
    const targetKey =
      action === "moderation ban" ? "user" : action === "moderation kick" ? "member" : undefined;
    const roleCommand =
      ["reaction-roles", "auto-roles", "vanity", "levels", "invite-tracking"].includes(
        moduleId ?? "",
      ) && context.args["role"] !== undefined;
    if (targetKey || roleCommand) {
      const guild = member.guild;
      await guild.roles.fetch();
      member = await guild.members.fetch({ user: context.actorId, force: true });
    }
    const moduleEnabled =
      moduleId && context.guildId
        ? await this.options.moduleEnabled?.(moduleId, context.guildId)
        : undefined;
    const commandEnabled =
      context.guildId && context.channelId
        ? await this.options.commandEnabled?.(command, context.guildId, context.channelId)
        : undefined;
    const grants = this.options.fakePermissions
      ? await this.options.fakePermissions.list(context.botId, member.guild.id, [
          ...member.roles.cache.keys(),
        ])
      : [];
    const gateFacts: Partial<Record<SpecialPermissionGate, boolean>> = {};
    if (this.options.resolveSpecialGate) {
      for (const gate of command.specialGates ?? []) {
        gateFacts[gate] = await this.options.resolveSpecialGate(gate, member);
      }
    }
    const channel =
      context.channelId && member.guild.channels.cache.has(context.channelId)
        ? member.guild.channels.cache.get(context.channelId)
        : undefined;
    const principal = permissionPrincipal(member, {
      isBotOperator: this.options.botOperatorIds?.has(member.id) === true,
    });
    const decision = authorizeCommand(command, principal, {
      args: context.args,
      ...(moduleEnabled !== undefined ? { moduleEnabled } : {}),
      ...(commandEnabled !== undefined ? { commandEnabled } : {}),
      fakePermissions: grants.map((grant) => grant.key),
      specialGateResults: gateFacts,
      missingBotPermissions: missingBotPermissions(command, member, channel),
    });
    if (!decision.allowed) {
      this.options.metrics?.increment("openbotia_discord_commands_denied_total", 1, {
        command: command.path.join("_"),
      });
      throw new Error(
        decision.reason ??
          (command.permission
            ? `This command requires the ${command.permission} permission.`
            : "You may not run this command."),
      );
    }

    if (command.entitlement && context.guildId && this.options.entitlements) {
      const current =
        (await this.options.entitlementCurrent?.(
          command.entitlement,
          context.botId,
          context.guildId,
        )) ?? 0;
      const check = await this.options.entitlements.check(
        { botId: context.botId, guildId: context.guildId, userId: context.actorId },
        command.entitlement,
        current,
      );
      if (!check.allowed) {
        throw new Error(
          `This command reached the ${command.entitlement} limit${check.limit ? ` (${check.current}/${check.limit})` : ""}.`,
        );
      }
    }

    const cooldown = command.cooldownMs ?? 1_000;
    const cooldownKey = `${context.guildId ?? "dm"}:${context.channelId ?? ""}:${context.actorId}:${command.path.join(" ")}`;
    const now = Date.now();
    for (const [key, entry] of this.cooldowns) {
      if (entry.expiresAt <= now) {
        this.cooldowns.delete(key);
      }
    }
    const existing = this.cooldowns.get(cooldownKey);
    if (existing && existing.expiresAt > now) {
      throw new Error(
        `This command is on cooldown for ${Math.ceil((existing.expiresAt - now) / 1_000)} seconds.`,
      );
    }
    this.cooldowns.set(cooldownKey, {
      actorId: context.actorId,
      commandPath: command.path.join(" "),
      expiresAt: now + cooldown,
    });
    try {
      if (targetKey || roleCommand) {
        const guild = member.guild;
        const bot = await guild.members.fetchMe({ force: true });
        const args = { ...context.args };
        const services: Record<string, unknown> = {
          ...context.services,
          botRoleRank: bot.roles.highest.position,
          actorRoleRank: member.roles.highest.position,
        };
        if (targetKey) {
          const id = String(args[targetKey]).replace(/^<@!?(\d+)>$/u, "$1");
          if (!/^\d{1,20}$/u.test(id)) throw new Error("Provide a server member ID or mention.");
          const target = await guild.members.fetch({ user: id, force: true });
          const check = discordMemberHierarchy(member, target, bot);
          if (!check.allowed) throw new Error(check.reason);
          args[targetKey] = target.id;
          services["authority"] = {
            actorId: member.id,
            targetId: target.id,
            ownerId: guild.ownerId,
            botId: context.botId,
            actorRank: member.roles.highest.position,
            targetRank: target.roles.highest.position,
            botRank: bot.roles.highest.position,
            isGuildMember: true,
          };
        } else {
          const id = String(args["role"]).replace(/^<@&(\d+)>$/u, "$1");
          const role = guild.roles.cache.get(id);
          if (!role || role.id === guild.id) throw new Error("Provide an assignable server role.");
          const check = discordRoleHierarchy(member, role, bot);
          if (!check.allowed) throw new Error(check.reason);
          args["role"] = role.id;
        }
        return await command.handler({ ...context, args, services });
      }
      return await command.handler(context);
    } finally {
      this.options.metrics?.observe(
        "openbotia_discord_command_duration_seconds",
        (Date.now() - started) / 1_000,
        {
          command: command.path.join("_"),
        },
      );
    }
  }

  private readSlashOption(
    interaction: ChatInputCommandInteraction,
    name: string,
    type: string,
  ): string | number | boolean | null {
    if (type === "number") {
      return interaction.options.getNumber(name, false);
    }
    if (type === "boolean") {
      return interaction.options.getBoolean(name, false);
    }
    if (type === "duration") {
      const value = interaction.options.getString(name, false);
      return value === null ? null : parseDuration(value);
    }
    return interaction.options.getString(name, false);
  }

  private target(guildId: string): SettingsTarget {
    return { botId: this.options.botId, guildId };
  }

  private async replyToPrefixError(message: Message, error: unknown): Promise<void> {
    const content =
      error instanceof CommandInputError
        ? error.message
        : error instanceof Error
          ? error.message
          : "The command could not be completed.";
    await safeDiscordWrite(() =>
      message.reply({
        content,
        allowedMentions: { parse: [], repliedUser: false },
      }),
    );
  }

  private reportUnexpected(error: unknown, context: Readonly<Record<string, unknown>>): void {
    const reference = crypto.randomUUID();
    this.options.logger.error("Unexpected Discord command failure.", {
      ...context,
      reference,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
