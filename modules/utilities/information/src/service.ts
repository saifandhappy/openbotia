export interface UserInformation {
  id: string;
  name: string;
  createdAt: Date;
  joinedAt?: Date;
  roleIds: readonly string[];
  badges: readonly string[];
  bot: boolean;
  avatarUrl?: string;
  bannerUrl?: string;
}

export interface ServerInformation {
  id: string;
  name: string;
  ownerId: string;
  createdAt: Date;
  memberCount: number;
  humanCount: number;
  botCount: number;
  boostCount: number;
  channelCount: number;
  features: readonly string[];
  iconUrl?: string;
}

export interface RoleInformation {
  id: string;
  name: string;
  position: number;
  colour: number;
  memberCount?: number;
  permissions: readonly string[];
  hoisted: boolean;
  mentionable: boolean;
}

export interface ChannelInformation {
  id: string;
  name: string;
  type: string;
  createdAt: Date;
  topic?: string;
  rateLimitSeconds?: number;
  ageRestricted: boolean;
}

export interface PermissionSource {
  permission: string;
  allowed: boolean;
  source: "base-role" | "role-allow" | "channel-allow" | "channel-deny" | "fake";
  sourceId?: string;
}

export interface BotInformation {
  name: string;
  version: string;
  uptimeSeconds: number;
  guildCount: number;
  shardId?: number;
  shardCount?: number;
  sourceUrl: string;
  supportUrl?: string;
}

export interface InformationProvider {
  user(guildId: string | undefined, userId: string): Promise<UserInformation>;
  server(guildId: string): Promise<ServerInformation>;
  role(guildId: string, roleId: string): Promise<RoleInformation>;
  roles(guildId: string): Promise<readonly RoleInformation[]>;
  channel(guildId: string, channelId: string): Promise<ChannelInformation>;
  memberPermissions(
    guildId: string,
    memberId: string,
    channelId?: string,
  ): Promise<readonly PermissionSource[]>;
  bans(
    guildId: string,
    cursor?: string,
  ): Promise<{
    items: readonly { userId: string; name: string; reason?: string }[];
    nextCursor?: string;
  }>;
  bot(): Promise<BotInformation>;
  devices?(guildId: string, memberId: string): Promise<readonly string[]>;
  invitePreview?(code: string): Promise<{
    guildName: string;
    memberCount?: number;
    presenceCount?: number;
  }>;
  recentJoins?(
    guildId: string,
    limit: number,
  ): Promise<readonly { userId: string; joinedAt: Date }[]>;
}

export interface InformationBugSink {
  report(input: {
    reporterId: string;
    guildId?: string;
    shardId?: number;
    description: string;
  }): Promise<string>;
}

export function pageItems<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize = 10,
): { items: readonly T[]; page: number; pages: number } {
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
    throw new Error("Page must be a positive integer.");
  }
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 50) {
    throw new Error("Page size must be between 1 and 50.");
  }
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.min(requestedPage, pages);
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    page,
    pages,
  };
}

export function formatDiscordTimestamp(date: Date): string {
  return `<t:${Math.floor(date.getTime() / 1_000)}:R>`;
}

export class InformationService {
  private readonly provider: InformationProvider;
  private readonly bugSink: InformationBugSink | undefined;

  constructor(provider: InformationProvider, bugSink?: InformationBugSink) {
    this.provider = provider;
    this.bugSink = bugSink;
  }

  async user(guildId: string | undefined, userId: string): Promise<string> {
    const user = await this.provider.user(guildId, userId);
    return [
      `User: ${user.name} (\`${user.id}\`)${user.bot ? " [bot]" : ""}`,
      `Account created: ${formatDiscordTimestamp(user.createdAt)}`,
      ...(user.joinedAt ? [`Joined server: ${formatDiscordTimestamp(user.joinedAt)}`] : []),
      `Roles: ${user.roleIds.length}`,
      `Badges: ${user.badges.length ? user.badges.join(", ") : "none"}`,
    ].join("\n");
  }

  async avatar(guildId: string | undefined, userId: string): Promise<string> {
    const user = await this.provider.user(guildId, userId);
    if (!user.avatarUrl) throw new Error("Discord did not provide an avatar URL for this user.");
    return user.avatarUrl;
  }

  async server(guildId: string): Promise<string> {
    const server = await this.provider.server(guildId);
    return [
      `${server.name} (\`${server.id}\`)`,
      `Owner: <@${server.ownerId}>`,
      `Created: ${formatDiscordTimestamp(server.createdAt)}`,
      `Members: ${server.memberCount} (${server.humanCount} human, ${server.botCount} bots)`,
      `Channels: ${server.channelCount}; boosts: ${server.boostCount}`,
      `Features: ${server.features.length ? server.features.join(", ") : "none"}`,
    ].join("\n");
  }

  async role(guildId: string, roleId: string): Promise<string> {
    const role = await this.provider.role(guildId, roleId);
    return [
      `${role.name} (\`${role.id}\`)`,
      `Position: ${role.position}; colour: #${role.colour.toString(16).padStart(6, "0")}`,
      `Members: ${role.memberCount ?? "partial cache"}`,
      `Hoisted: ${role.hoisted ? "yes" : "no"}; mentionable: ${role.mentionable ? "yes" : "no"}`,
      `Permissions: ${role.permissions.length ? role.permissions.join(", ") : "none"}`,
    ].join("\n");
  }

  async roles(guildId: string, page: number): Promise<string> {
    const roles = [...(await this.provider.roles(guildId))].sort(
      (left, right) => right.position - left.position,
    );
    const paged = pageItems(roles, page, 20);
    return `${paged.items
      .map((role) => `${role.name} — ${role.memberCount ?? "?"} members`)
      .join("\n")}\nPage ${paged.page}/${paged.pages}`;
  }

  async channel(guildId: string, channelId: string): Promise<string> {
    const channel = await this.provider.channel(guildId, channelId);
    return [
      `${channel.name} (\`${channel.id}\`)`,
      `Type: ${channel.type}`,
      `Created: ${formatDiscordTimestamp(channel.createdAt)}`,
      `Topic: ${channel.topic ?? "none"}`,
      `Slowmode: ${channel.rateLimitSeconds ?? 0}s; age restricted: ${
        channel.ageRestricted ? "yes" : "no"
      }`,
    ].join("\n");
  }

  async permissions(guildId: string, memberId: string, channelId?: string): Promise<string> {
    const entries = await this.provider.memberPermissions(guildId, memberId, channelId);
    return entries
      .map(
        (entry) =>
          `${entry.allowed ? "allow" : "deny"} ${entry.permission} (${entry.source}${
            entry.sourceId ? ` ${entry.sourceId}` : ""
          })`,
      )
      .join("\n");
  }

  async bans(
    guildId: string,
    cursor?: string,
  ): Promise<{
    content: string;
    nextCursor?: string;
  }> {
    const page = await this.provider.bans(guildId, cursor);
    return {
      content:
        page.items.length === 0
          ? "No bans were returned."
          : page.items
              .map(
                (item) =>
                  `${item.name} (\`${item.userId}\`)${item.reason ? ` — ${item.reason}` : ""}`,
              )
              .join("\n"),
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
    };
  }

  async bot(): Promise<string> {
    const bot = await this.provider.bot();
    return [
      `${bot.name} ${bot.version}`,
      `Uptime: ${bot.uptimeSeconds}s; servers: ${bot.guildCount}`,
      ...(bot.shardId !== undefined
        ? [`Shard: ${bot.shardId}/${bot.shardCount ?? "unknown"}`]
        : []),
      `OpenBotia source: ${bot.sourceUrl}`,
      ...(bot.supportUrl ? [`Support: ${bot.supportUrl}`] : []),
    ].join("\n");
  }

  async devices(guildId: string, memberId: string): Promise<string> {
    if (!this.provider.devices) {
      throw new Error("Device presence is unavailable because the presence worker is not running.");
    }
    const devices = await this.provider.devices(guildId, memberId);
    return devices.length > 0 ? devices.join(", ") : "No current device presence is available.";
  }

  async invite(code: string): Promise<string> {
    if (!this.provider.invitePreview) {
      throw new Error(
        "Invite lookup is unavailable because no Discord invite provider is configured.",
      );
    }
    const invite = await this.provider.invitePreview(code);
    return `${invite.guildName} — ${invite.memberCount ?? "unknown"} members; ${
      invite.presenceCount ?? "unknown"
    } online`;
  }

  async reportBug(
    actorId: string,
    description: string,
    guildId?: string,
    shardId?: number,
  ): Promise<string> {
    if (!this.bugSink) {
      throw new Error(
        "Bug reporting is unavailable because no operator report sink is configured.",
      );
    }
    if (description.trim().length < 10 || description.length > 2_000) {
      throw new Error("Bug descriptions must contain 10-2,000 characters.");
    }
    return this.bugSink.report({
      reporterId: actorId,
      description: description.trim(),
      ...(guildId ? { guildId } : {}),
      ...(shardId !== undefined ? { shardId } : {}),
    });
  }
}
