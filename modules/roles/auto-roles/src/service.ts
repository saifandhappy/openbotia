export type AutoRoleFilter = "all" | "humans" | "bots";

export interface RoleMetadata {
  id: string;
  rank: number;
  managed: boolean;
  permissions: readonly string[];
}

export interface AutoRoleEntry {
  roleId: string;
  filter: AutoRoleFilter;
  delayMs: number;
  paused: boolean;
}

export interface AutoRoleConfiguration {
  botId: string;
  guildId: string;
  roles: readonly AutoRoleEntry[];
  waitForVerification: boolean;
  stickyRolesEnabled: boolean;
  stickyIgnoredRoleIds: readonly string[];
  mandatoryRestoredRoleIds: readonly string[];
}

export interface StickyRoleRecord {
  botId: string;
  guildId: string;
  memberId: string;
  roleIds: readonly string[];
  expiresAt: Date;
}

export interface AutoRoleRepository {
  get(botId: string, guildId: string): Promise<AutoRoleConfiguration | undefined>;
  save(configuration: AutoRoleConfiguration): Promise<void>;
  rememberMember(record: StickyRoleRecord): Promise<void>;
  takeMember(
    botId: string,
    guildId: string,
    memberId: string,
    now: Date,
  ): Promise<readonly string[]>;
}

export interface AutoRoleGateway {
  role(roleId: string): Promise<RoleMetadata | undefined>;
  botTopRoleRank(): Promise<number>;
  memberExists?(guildId: string, memberId: string): Promise<boolean>;
  addRoles(guildId: string, memberId: string, roleIds: readonly string[]): Promise<void>;
}

export interface AutoRoleScheduler {
  schedule(
    id: string,
    runAt: Date,
    payload: { botId: string; guildId: string; memberId: string; roleIds: string[] },
  ): Promise<void>;
}

export interface AutoRoleJoin {
  guildId: string;
  memberId: string;
  isBot: boolean;
  verified: boolean;
  occurredAt: Date;
}

const DANGEROUS_PERMISSIONS = new Set([
  "administrator",
  "manage_guild",
  "manage_roles",
  "manage_channels",
  "manage_webhooks",
  "ban_members",
  "kick_members",
  "moderate_members",
  "mention_everyone",
]);

export function defaultAutoRoleConfiguration(
  botId: string,
  guildId: string,
): AutoRoleConfiguration {
  return {
    botId,
    guildId,
    roles: [],
    waitForVerification: true,
    stickyRolesEnabled: false,
    stickyIgnoredRoleIds: [],
    mandatoryRestoredRoleIds: [],
  };
}

export function roleIsSafe(role: RoleMetadata, botRank: number): boolean {
  return (
    Number.isSafeInteger(role.rank) &&
    role.rank > 0 &&
    Number.isSafeInteger(botRank) &&
    !role.managed &&
    role.rank < botRank &&
    !role.permissions.some((permission) =>
      DANGEROUS_PERMISSIONS.has(permission.toLocaleLowerCase()),
    )
  );
}

export function roleCanBeRestored(role: RoleMetadata, botRank: number): boolean {
  return roleIsSafe(role, botRank);
}

export function entryApplies(entry: AutoRoleEntry, isBot: boolean): boolean {
  return (
    !entry.paused &&
    (entry.filter === "all" ||
      (entry.filter === "bots" && isBot) ||
      (entry.filter === "humans" && !isBot))
  );
}

export class AutoRoleService {
  private readonly repository: AutoRoleRepository;
  private readonly gateway: AutoRoleGateway;
  private readonly scheduler: AutoRoleScheduler | undefined;
  private readonly maximumRoles: number;
  private readonly now: () => Date;

  constructor(
    repository: AutoRoleRepository,
    gateway: AutoRoleGateway,
    scheduler?: AutoRoleScheduler,
    maximumRoles = 50,
    now: () => Date = () => new Date(),
  ) {
    this.repository = repository;
    this.gateway = gateway;
    this.scheduler = scheduler;
    this.maximumRoles = maximumRoles;
    this.now = now;
  }

  async configuration(botId: string, guildId: string): Promise<AutoRoleConfiguration> {
    const stored = await this.repository.get(botId, guildId);
    if (!stored) return defaultAutoRoleConfiguration(botId, guildId);
    return {
      ...stored,
      stickyIgnoredRoleIds: stored.stickyIgnoredRoleIds ?? [],
      mandatoryRestoredRoleIds: stored.mandatoryRestoredRoleIds ?? [],
    };
  }

  async add(
    botId: string,
    guildId: string,
    roleId: string,
    filter: AutoRoleFilter,
    delayMs: number,
    botRank: number,
  ): Promise<void> {
    if (delayMs < 0 || delayMs > 30 * 24 * 60 * 60 * 1_000) {
      throw new Error("Auto-role delay must be between zero and 30 days.");
    }
    const role = await this.gateway.role(roleId);
    if (!role) throw new Error("That role no longer exists.");
    if (!roleIsSafe(role, botRank)) {
      throw new Error("Dangerous, managed, or too-high roles cannot be assigned automatically.");
    }
    const config = await this.configuration(botId, guildId);
    if (
      !config.roles.some((entry) => entry.roleId === roleId) &&
      config.roles.length >= this.maximumRoles
    ) {
      throw new Error(`This server may configure at most ${this.maximumRoles} auto roles.`);
    }
    await this.repository.save({
      ...config,
      roles: [
        ...config.roles.filter((entry) => entry.roleId !== roleId),
        { roleId, filter, delayMs, paused: false },
      ],
    });
  }

  async remove(botId: string, guildId: string, roleId: string): Promise<void> {
    const config = await this.configuration(botId, guildId);
    await this.repository.save({
      ...config,
      roles: config.roles.filter((entry) => entry.roleId !== roleId),
    });
  }

  async clear(botId: string, guildId: string): Promise<void> {
    const config = await this.configuration(botId, guildId);
    await this.repository.save({ ...config, roles: [] });
  }

  async onJoin(botId: string, event: AutoRoleJoin): Promise<readonly string[]> {
    const config = await this.configuration(botId, event.guildId);
    const verificationHoldsAssignment = config.waitForVerification && !event.verified;
    let rolesChanged = false;
    const applicable = verificationHoldsAssignment
      ? []
      : config.roles.filter((entry) => entryApplies(entry, event.isBot));
    const entries: AutoRoleEntry[] = [];
    const applicableBotRank = applicable.length > 0 ? await this.gateway.botTopRoleRank() : 0;
    for (const entry of applicable) {
      const role = await this.gateway.role(entry.roleId);
      if (!role) {
        rolesChanged = true;
        continue;
      }
      if (roleIsSafe(role, applicableBotRank)) {
        entries.push(entry);
      } else {
        rolesChanged = true;
      }
    }
    if (entries.some((entry) => entry.delayMs > 0) && !this.scheduler) {
      throw new Error(
        "A delayed auto role is configured but no persistent job scheduler is available.",
      );
    }
    if (rolesChanged) {
      await this.repository.save({
        ...config,
        roles: config.roles.filter(
          (entry) =>
            !entryApplies(entry, event.isBot) ||
            entries.some((candidate) => candidate.roleId === entry.roleId),
        ),
      });
    }
    const immediate = entries.filter((entry) => entry.delayMs === 0).map((entry) => entry.roleId);
    if (immediate.length > 0) {
      await this.gateway.addRoles(event.guildId, event.memberId, immediate);
    }
    for (const entry of entries.filter((candidate) => candidate.delayMs > 0)) {
      await this.scheduler?.schedule(
        `autorole:${event.guildId}:${event.memberId}:${entry.roleId}`,
        new Date(event.occurredAt.getTime() + entry.delayMs),
        {
          botId,
          guildId: event.guildId,
          memberId: event.memberId,
          roleIds: [entry.roleId],
        },
      );
    }
    const sticky = await this.repository.takeMember(
      botId,
      event.guildId,
      event.memberId,
      this.now(),
    );
    const restoreBotRank =
      sticky.length > 0
        ? applicableBotRank || (await this.gateway.botTopRoleRank())
        : applicableBotRank;
    const restore =
      sticky.length > 0
        ? sticky.filter(
            (roleId) =>
              config.mandatoryRestoredRoleIds.includes(roleId) ||
              (config.stickyRolesEnabled && !config.stickyIgnoredRoleIds.includes(roleId)),
          )
        : [];
    const safeRestore: string[] = [];
    for (const roleId of restore) {
      const role = await this.gateway.role(roleId);
      if (role && roleCanBeRestored(role, restoreBotRank)) safeRestore.push(roleId);
    }
    if (safeRestore.length > 0) {
      await this.gateway.addRoles(event.guildId, event.memberId, safeRestore);
    }
    return [...new Set([...immediate, ...safeRestore])];
  }

  async onLeave(
    botId: string,
    guildId: string,
    memberId: string,
    roleIds: readonly string[],
  ): Promise<void> {
    const config = await this.configuration(botId, guildId);
    const persisted = config.stickyRolesEnabled
      ? roleIds.filter((roleId) => !config.stickyIgnoredRoleIds.includes(roleId))
      : roleIds.filter((roleId) => config.mandatoryRestoredRoleIds.includes(roleId));
    if (persisted.length === 0) return;
    await this.repository.rememberMember({
      botId,
      guildId,
      memberId,
      roleIds: persisted,
      expiresAt: new Date(this.now().getTime() + 30 * 24 * 60 * 60 * 1_000),
    });
  }

  async sync(
    botId: string,
    guildId: string,
    roleId: string,
    memberIds: readonly string[],
  ): Promise<{
    assigned: number;
  }> {
    const config = await this.configuration(botId, guildId);
    const role = await this.gateway.role(roleId);
    if (
      !config.roles.some((entry) => entry.roleId === roleId && !entry.paused) ||
      !role ||
      !roleIsSafe(role, await this.gateway.botTopRoleRank())
    )
      throw new Error("That auto role is unavailable.");
    let assigned = 0;
    for (const memberId of memberIds) {
      await this.gateway.addRoles(guildId, memberId, [roleId]);
      assigned += 1;
    }
    return { assigned };
  }

  async applyScheduledRoles(input: {
    botId: string;
    guildId: string;
    memberId: string;
    roleIds: readonly string[];
  }): Promise<readonly string[]> {
    if (
      this.gateway.memberExists &&
      !(await this.gateway.memberExists(input.guildId, input.memberId))
    ) {
      return [];
    }
    const botRank = await this.gateway.botTopRoleRank();
    const safe = [];
    for (const roleId of input.roleIds) {
      const role = await this.gateway.role(roleId);
      if (role && roleIsSafe(role, botRank)) safe.push(roleId);
    }
    if (safe.length > 0) await this.gateway.addRoles(input.guildId, input.memberId, safe);
    return safe;
  }
}

export class MemoryAutoRoleRepository implements AutoRoleRepository {
  private readonly configurations = new Map<string, AutoRoleConfiguration>();
  private readonly sticky = new Map<string, StickyRoleRecord>();

  async get(botId: string, guildId: string): Promise<AutoRoleConfiguration | undefined> {
    const value = this.configurations.get(`${botId}:${guildId}`);
    return value ? structuredClone(value) : undefined;
  }

  async save(configuration: AutoRoleConfiguration): Promise<void> {
    this.configurations.set(
      `${configuration.botId}:${configuration.guildId}`,
      structuredClone(configuration),
    );
  }

  async rememberMember(record: StickyRoleRecord): Promise<void> {
    this.sticky.set(
      `${record.botId}:${record.guildId}:${record.memberId}`,
      structuredClone(record),
    );
  }

  async takeMember(
    botId: string,
    guildId: string,
    memberId: string,
    now: Date,
  ): Promise<readonly string[]> {
    const key = `${botId}:${guildId}:${memberId}`;
    const record = this.sticky.get(key);
    this.sticky.delete(key);
    if (!record || record.expiresAt <= now) return [];
    return [...record.roleIds];
  }
}
