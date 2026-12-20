export interface DisabledCommand {
  target: string;
  moduleId?: string;
  channelId?: string;
}

export interface CommandRestriction {
  target: string;
  roleId: string;
}

export interface IgnoredSource {
  kind: "member" | "role" | "channel";
  id: string;
}

export interface CommandPermissionConfiguration {
  botId: string;
  guildId: string;
  disabled: readonly DisabledCommand[];
  restrictions: readonly CommandRestriction[];
  ignored: readonly IgnoredSource[];
  botChannels: readonly string[];
  administratorsBypass: boolean;
  replyWhenBlocked: boolean;
}

export interface CommandPermissionRepository {
  get(botId: string, guildId: string): Promise<CommandPermissionConfiguration | undefined>;
  save(configuration: CommandPermissionConfiguration): Promise<void>;
}

export interface CommandInvocation {
  path: readonly string[];
  moduleId: string;
  channelId: string;
  actorId: string;
  roleIds: readonly string[];
  hasManageServer: boolean;
  hasManageMessages: boolean;
}

export interface CommandPolicyDecision {
  allowed: boolean;
  reason?: string;
  silent: boolean;
}

const PROTECTED_TARGETS = new Set([
  "disable",
  "enable",
  "restrict",
  "ignore",
  "botchannel",
  "help",
  "prefix",
  "setup",
  "antinuke",
  "antiraid",
  "panic",
]);

export function defaultCommandPermissionConfiguration(
  botId: string,
  guildId: string,
): CommandPermissionConfiguration {
  return {
    botId,
    guildId,
    disabled: [],
    restrictions: [],
    ignored: [],
    botChannels: [],
    administratorsBypass: true,
    replyWhenBlocked: true,
  };
}

export function normalizeCommandTarget(value: string): string {
  const normalized = value.trim().toLocaleLowerCase().replace(/\s+/gu, " ");
  if (normalized.length === 0 || normalized.length > 191) {
    throw new Error("Command targets must contain 1-191 characters.");
  }
  return normalized;
}

export function isProtectedCommandTarget(target: string): boolean {
  const normalized = normalizeCommandTarget(target);
  return [...PROTECTED_TARGETS].some(
    (protectedTarget) =>
      normalized === protectedTarget || normalized.startsWith(`${protectedTarget} `),
  );
}

export function evaluateCommandPolicy(
  invocation: CommandInvocation,
  configuration: CommandPermissionConfiguration,
): CommandPolicyDecision {
  const path = invocation.path.join(" ").toLocaleLowerCase();
  const ignoredStaff = invocation.hasManageServer;
  const ignored = configuration.ignored.some(
    (source) =>
      (source.kind === "member" && source.id === invocation.actorId) ||
      (source.kind === "role" && invocation.roleIds.includes(source.id)) ||
      (source.kind === "channel" && source.id === invocation.channelId),
  );
  if (ignored && !ignoredStaff) {
    return { allowed: false, reason: "Commands from this source are ignored.", silent: true };
  }

  if (
    configuration.botChannels.length > 0 &&
    !invocation.hasManageMessages &&
    !configuration.botChannels.includes(invocation.channelId)
  ) {
    return {
      allowed: false,
      reason: "Non-staff commands are limited to the configured bot channels.",
      silent: false,
    };
  }

  const bypass = invocation.hasManageServer && configuration.administratorsBypass;
  if (!bypass) {
    const disabled = configuration.disabled.some(
      (entry) =>
        (!entry.channelId || entry.channelId === invocation.channelId) &&
        (entry.moduleId === invocation.moduleId ||
          path === entry.target ||
          path.startsWith(`${entry.target} `)),
    );
    if (disabled) {
      return {
        allowed: false,
        reason: "This command is disabled in the current scope.",
        silent: false,
      };
    }

    const restrictions = configuration.restrictions.filter(
      (entry) => path === entry.target || path.startsWith(`${entry.target} `),
    );
    if (
      restrictions.length > 0 &&
      !restrictions.some((entry) => invocation.roleIds.includes(entry.roleId))
    ) {
      return {
        allowed: false,
        reason: "Your roles do not meet this command's server restriction.",
        silent: false,
      };
    }
  }
  return { allowed: true, silent: false };
}

export class CommandPermissionService {
  private readonly repository: CommandPermissionRepository;

  constructor(repository: CommandPermissionRepository) {
    this.repository = repository;
  }

  async configuration(botId: string, guildId: string): Promise<CommandPermissionConfiguration> {
    return (
      (await this.repository.get(botId, guildId)) ??
      defaultCommandPermissionConfiguration(botId, guildId)
    );
  }

  async evaluate(
    invocation: CommandInvocation,
    botId: string,
    guildId: string,
  ): Promise<CommandPolicyDecision> {
    return evaluateCommandPolicy(invocation, await this.configuration(botId, guildId));
  }

  async disable(
    botId: string,
    guildId: string,
    target: string,
    channelId?: string,
    moduleId?: string,
  ): Promise<CommandPermissionConfiguration> {
    const normalized = normalizeCommandTarget(target);
    if (isProtectedCommandTarget(normalized)) {
      throw new Error(`Protected command "${normalized}" cannot be disabled.`);
    }
    const config = await this.configuration(botId, guildId);
    if (
      config.disabled.some(
        (entry) =>
          entry.target === normalized &&
          entry.channelId === channelId &&
          entry.moduleId === moduleId,
      )
    ) {
      return config;
    }
    return this.save({
      ...config,
      disabled: [
        ...config.disabled,
        {
          target: normalized,
          ...(channelId ? { channelId } : {}),
          ...(moduleId ? { moduleId } : {}),
        },
      ],
    });
  }

  async enable(
    botId: string,
    guildId: string,
    target: string,
    channelId?: string,
  ): Promise<CommandPermissionConfiguration> {
    const normalized = normalizeCommandTarget(target);
    const config = await this.configuration(botId, guildId);
    return this.save({
      ...config,
      disabled: config.disabled.filter(
        (entry) => entry.target !== normalized || entry.channelId !== channelId,
      ),
    });
  }

  async restrict(
    botId: string,
    guildId: string,
    target: string,
    roleId: string,
  ): Promise<CommandPermissionConfiguration> {
    const normalized = normalizeCommandTarget(target);
    if (isProtectedCommandTarget(normalized)) {
      throw new Error(`Protected command "${normalized}" cannot be restricted.`);
    }
    const config = await this.configuration(botId, guildId);
    if (
      config.restrictions.some((entry) => entry.target === normalized && entry.roleId === roleId)
    ) {
      return config;
    }
    return this.save({
      ...config,
      restrictions: [...config.restrictions, { target: normalized, roleId }],
    });
  }

  async unrestrict(
    botId: string,
    guildId: string,
    target: string,
    roleId: string,
  ): Promise<CommandPermissionConfiguration> {
    const normalized = normalizeCommandTarget(target);
    const config = await this.configuration(botId, guildId);
    return this.save({
      ...config,
      restrictions: config.restrictions.filter(
        (entry) => entry.target !== normalized || entry.roleId !== roleId,
      ),
    });
  }

  async setIgnored(
    botId: string,
    guildId: string,
    source: IgnoredSource,
    present: boolean,
  ): Promise<CommandPermissionConfiguration> {
    const config = await this.configuration(botId, guildId);
    const filtered = config.ignored.filter(
      (entry) => entry.kind !== source.kind || entry.id !== source.id,
    );
    return this.save({
      ...config,
      ignored: present ? [...filtered, source] : filtered,
    });
  }

  async setBotChannels(
    botId: string,
    guildId: string,
    channelIds: readonly string[],
  ): Promise<CommandPermissionConfiguration> {
    const normalized = [...new Set(channelIds.map((id) => id.trim()).filter(Boolean))];
    return this.save({
      ...(await this.configuration(botId, guildId)),
      botChannels: normalized,
    });
  }

  async reset(botId: string, guildId: string): Promise<CommandPermissionConfiguration> {
    return this.save(defaultCommandPermissionConfiguration(botId, guildId));
  }

  async cleanupRole(
    botId: string,
    guildId: string,
    roleId: string,
  ): Promise<CommandPermissionConfiguration> {
    const config = await this.configuration(botId, guildId);
    return this.save({
      ...config,
      restrictions: config.restrictions.filter((entry) => entry.roleId !== roleId),
      ignored: config.ignored.filter((entry) => entry.kind !== "role" || entry.id !== roleId),
    });
  }

  private async save(
    configuration: CommandPermissionConfiguration,
  ): Promise<CommandPermissionConfiguration> {
    await this.repository.save(configuration);
    return structuredClone(configuration);
  }
}

export class MemoryCommandPermissionRepository implements CommandPermissionRepository {
  private readonly configurations = new Map<string, CommandPermissionConfiguration>();

  async get(botId: string, guildId: string): Promise<CommandPermissionConfiguration | undefined> {
    const value = this.configurations.get(`${botId}:${guildId}`);
    return value ? structuredClone(value) : undefined;
  }

  async save(configuration: CommandPermissionConfiguration): Promise<void> {
    this.configurations.set(
      `${configuration.botId}:${configuration.guildId}`,
      structuredClone(configuration),
    );
  }
}
