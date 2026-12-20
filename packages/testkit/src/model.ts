export type MockPermission =
  | "administrator"
  | "manage_guild"
  | "manage_roles"
  | "manage_channels"
  | "manage_webhooks"
  | "view_channel"
  | "send_messages"
  | "read_message_history"
  | "ban_members"
  | "kick_members"
  | string;

export interface MockPermissionOverwrite {
  allow: ReadonlySet<MockPermission>;
  deny: ReadonlySet<MockPermission>;
}

export interface MockRole {
  id: string;
  name: string;
  position: number;
  permissions: ReadonlySet<MockPermission>;
  managed?: boolean;
}

export interface MockMember {
  id: string;
  roleIds: readonly string[];
  bot?: boolean;
  owner?: boolean;
  permissionsOverride?: ReadonlySet<MockPermission>;
}

export interface MockChannel {
  id: string;
  guildId: string;
  type: "text" | "voice" | "forum" | "category";
  name: string;
  memberOverwrites?: Readonly<Record<string, MockPermissionOverwrite>>;
  webhookIds: string[];
  rateLimitedUntil?: number;
}

export interface MockMessage {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  partial?: boolean;
}

export class MockDiscordModel {
  readonly roles = new Map<string, MockRole>();
  readonly members = new Map<string, MockMember>();
  readonly channels = new Map<string, MockChannel>();
  readonly messages = new Map<string, MockMessage>();
  readonly guildId: string;
  readonly ownerId: string;
  readonly botId: string;

  constructor(guildId = "guild-1", ownerId = "owner-1", botId = "bot-1") {
    this.guildId = guildId;
    this.ownerId = ownerId;
    this.botId = botId;
  }

  addRole(role: MockRole): this {
    this.roles.set(role.id, role);
    return this;
  }

  addMember(member: MockMember): this {
    this.members.set(member.id, member);
    return this;
  }

  addChannel(channel: MockChannel): this {
    this.channels.set(channel.id, channel);
    return this;
  }

  permissionsFor(memberId: string, channelId?: string): ReadonlySet<MockPermission> {
    const member = this.members.get(memberId);
    if (!member) {
      return new Set();
    }
    const permissions = new Set<MockPermission>(member.permissionsOverride ?? []);
    for (const roleId of member.roleIds) {
      const role = this.roles.get(roleId);
      if (!role) {
        continue;
      }
      for (const permission of role.permissions) {
        permissions.add(permission);
      }
      if (permissions.has("administrator")) {
        return new Set(["administrator"]);
      }
    }
    if (channelId) {
      const overwrite = this.channels.get(channelId)?.memberOverwrites?.[memberId];
      if (overwrite) {
        for (const denied of overwrite.deny) {
          permissions.delete(denied);
        }
        for (const allowed of overwrite.allow) {
          permissions.add(allowed);
        }
      }
    }
    return permissions;
  }

  highestRole(memberId: string): MockRole | undefined {
    const member = this.members.get(memberId);
    return member?.roleIds
      .map((roleId) => this.roles.get(roleId))
      .filter((role): role is MockRole => Boolean(role))
      .sort((left, right) => right.position - left.position)[0];
  }
}

export function hasMockPermission(
  permissions: ReadonlySet<MockPermission>,
  permission: MockPermission,
): boolean {
  return permissions.has("administrator") || permissions.has(permission);
}
