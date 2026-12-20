import type { CommandDefinition } from "./manifest.js";

export const FAKE_PERMISSION_KEYS = [
  "administrator",
  "manage_guild",
  "view_audit_log",
  "view_guild_insights",
  "manage_roles",
  "manage_channels",
  "manage_webhooks",
  "manage_guild_expressions",
  "create_guild_expressions",
  "manage_events",
  "create_events",
  "create_instant_invite",
  "change_nickname",
  "manage_nicknames",
  "kick_members",
  "ban_members",
  "moderate_members",
  "view_channel",
  "send_messages",
  "send_messages_in_threads",
  "create_public_threads",
  "create_private_threads",
  "manage_threads",
  "manage_messages",
  "embed_links",
  "attach_files",
  "add_reactions",
  "use_external_emojis",
  "use_external_stickers",
  "mention_everyone",
  "read_message_history",
  "send_tts_messages",
  "send_voice_messages",
  "send_polls",
  "use_application_commands",
  "connect",
  "speak",
  "stream",
  "use_vad",
  "priority_speaker",
  "mute_members",
  "deafen_members",
  "move_members",
  "use_soundboard",
  "use_external_sounds",
  "request_to_speak",
  "use_embedded_activities",
] as const;

export const DANGEROUS_PERMISSION_KEYS = [
  "administrator",
  "manage_guild",
  "manage_roles",
  "manage_channels",
  "manage_webhooks",
  "kick_members",
  "ban_members",
  "moderate_members",
  "mention_everyone",
  "manage_guild_expressions",
  "manage_threads",
  "manage_messages",
  "manage_nicknames",
  "view_audit_log",
] as const;

const PERMISSION_ALIASES: Readonly<Record<string, string>> = {
  manage_server: "manage_guild",
  manage_expressions: "manage_guild_expressions",
  view_insights: "view_guild_insights",
};

const fakePermissionSet = new Set<string>(FAKE_PERMISSION_KEYS);
const dangerousPermissionSet = new Set<string>(DANGEROUS_PERMISSION_KEYS);

export type SpecialPermissionGate =
  "owner" | "antinuke-admin" | "trusted" | "whitelisted" | "bot-operator";

export interface PermissionPrincipal {
  id: string;
  roleIds: readonly string[];
  permissions: ReadonlySet<string>;
  isOwner: boolean;
  isAdministrator?: boolean;
  isAntinukeAdmin?: boolean;
  isTrusted?: boolean;
  isWhitelisted?: boolean;
  isBotOperator?: boolean;
}

export interface FakePermissionGrant {
  botId: string;
  guildId: string;
  roleId: string;
  key: string;
  grantedBy: string;
  grantedAt: string;
}

export interface FakePermissionStore {
  list(
    botId: string,
    guildId: string,
    roleIds?: readonly string[],
  ): Promise<readonly FakePermissionGrant[]>;
  grant(grant: FakePermissionGrant): Promise<void>;
  revoke(botId: string, guildId: string, roleId: string, key?: string): Promise<number>;
}

export interface PermissionDecision {
  allowed: boolean;
  code:
    | "allowed"
    | "module-disabled"
    | "command-disabled"
    | "role-restricted"
    | "permission-denied"
    | "special-gate"
    | "bot-permission"
    | "hierarchy";
  reason?: string;
}

export interface CommandAuthorizationFacts {
  args?: Readonly<Record<string, unknown>>;
  moduleEnabled?: boolean;
  commandEnabled?: boolean;
  roleRestrictionAllows?: boolean;
  fakePermissions?: ReadonlySet<string> | readonly string[];
  specialGateResults?: Partial<Record<SpecialPermissionGate, boolean>>;
  missingBotPermissions?: readonly string[];
  hierarchy?: PermissionDecision;
}

export function normalizePermissionKey(key: string): string {
  const normalized = key.trim().replaceAll("`", "").toLocaleLowerCase();
  return PERMISSION_ALIASES[normalized] ?? normalized;
}

export function isFakePermissionKey(key: string): boolean {
  return fakePermissionSet.has(normalizePermissionKey(key));
}

export function isDangerousPermission(key: string): boolean {
  return dangerousPermissionSet.has(normalizePermissionKey(key));
}

export function hasFakePermission(
  required: string,
  grants: ReadonlySet<string> | readonly string[],
): boolean {
  const normalized = new Set(
    [...grants].map(normalizePermissionKey).filter((key) => fakePermissionSet.has(key)),
  );
  return normalized.has("administrator") || normalized.has(normalizePermissionKey(required));
}

export function mayUseFakePermission(
  command: CommandDefinition,
  roleIds: readonly string[],
  grants: readonly FakePermissionGrant[],
): boolean {
  if (!command.permission) {
    return true;
  }
  const roleSet = new Set(roleIds);
  return hasFakePermission(
    command.permission,
    grants.filter((grant) => roleSet.has(grant.roleId)).map((grant) => grant.key),
  );
}

export function passesSpecialGate(
  gate: SpecialPermissionGate,
  principal: PermissionPrincipal,
): boolean {
  if (principal.isOwner && gate !== "bot-operator") {
    return true;
  }
  switch (gate) {
    case "owner":
      return principal.isOwner;
    case "antinuke-admin":
      return principal.isOwner || principal.isAntinukeAdmin === true;
    case "trusted":
      return principal.isTrusted === true;
    case "whitelisted":
      return principal.isWhitelisted === true;
    case "bot-operator":
      return principal.isBotOperator === true;
  }
}

export function authorizeCommand(
  command: CommandDefinition,
  principal: PermissionPrincipal,
  facts: CommandAuthorizationFacts = {},
): PermissionDecision {
  if (facts.moduleEnabled === false) {
    return denied("module-disabled", "The module is disabled.");
  }
  if (facts.commandEnabled === false && !principal.isOwner && principal.isAdministrator !== true) {
    return denied("command-disabled", "The command is disabled here.");
  }
  if (
    facts.roleRestrictionAllows === false &&
    !principal.isOwner &&
    principal.isAdministrator !== true
  ) {
    return denied("role-restricted", "Your roles are not allowed to run this command.");
  }

  const permission =
    command.permissionForArgs && facts.args
      ? command.permissionForArgs(facts.args)
      : command.permission;
  const required = permission && normalizePermissionKey(permission);
  const permissionPasses =
    !required ||
    principal.isOwner ||
    principal.isAdministrator === true ||
    principal.permissions.has(required) ||
    (!["kick_members", "ban_members"].includes(required) &&
      hasFakePermission(required, facts.fakePermissions ?? []));
  if (!permissionPasses) {
    return denied("permission-denied", `This command requires ${permission}.`);
  }

  for (const gate of command.specialGates ?? []) {
    const gatePasses = facts.specialGateResults?.[gate] ?? passesSpecialGate(gate, principal);
    if (!gatePasses) {
      return denied("special-gate", `This command requires the ${gate} gate.`);
    }
  }

  if ((facts.missingBotPermissions?.length ?? 0) > 0) {
    return denied(
      "bot-permission",
      `The bot needs these permissions: ${(facts.missingBotPermissions ?? []).join(", ")}.`,
    );
  }
  if (facts.hierarchy && !facts.hierarchy.allowed) {
    return facts.hierarchy;
  }
  return { allowed: true, code: "allowed" };
}

function denied(
  code: Exclude<PermissionDecision["code"], "allowed">,
  reason: string,
): PermissionDecision {
  return { allowed: false, code, reason };
}

export interface HierarchyMember {
  id: string;
  ownerId: string;
  botId: string;
  highestRolePosition: number;
  isOwner?: boolean;
}

export interface HierarchyRole {
  id: string;
  position: number;
  managed: boolean;
}

export interface HierarchyCheckInput {
  actor: HierarchyMember;
  bot: HierarchyMember;
  target?: HierarchyMember;
  role?: HierarchyRole;
}

export interface RoleGrantReader {
  roleGrantHierarchy(
    guildId: string,
    memberId: string,
    roleIds: readonly string[],
  ): Promise<{
    memberPosition: number;
    botPosition: number;
    roles: readonly HierarchyRole[];
  }>;
}

export async function assertRoleGrants(
  reader: RoleGrantReader,
  guildId: string,
  memberId: string,
  roleIds: readonly string[],
): Promise<void> {
  if (!roleIds.length) return;
  const { memberPosition, botPosition, roles } = await reader.roleGrantHierarchy(
    guildId,
    memberId,
    roleIds,
  );
  const byId = new Map(roles.map((role) => [role.id, role]));
  for (const id of roleIds) {
    const role = byId.get(id);
    if (
      !role ||
      role.managed !== false ||
      id === guildId ||
      ![memberPosition, botPosition, role.position].every(
        (n) => Number.isSafeInteger(n) && n > 0,
      ) ||
      role.position >= memberPosition ||
      role.position >= botPosition
    ) {
      throw new Error("The role must be below both the member and the bot in the role hierarchy.");
    }
  }
}

export function checkHierarchy(input: HierarchyCheckInput): PermissionDecision {
  const { actor, bot, target, role } = input;
  if (target && (target.id === target.ownerId || target.isOwner === true)) {
    return denied("hierarchy", "The server owner cannot be targeted.");
  }
  if (target?.id === bot.botId) {
    return denied("hierarchy", "The bot cannot target itself.");
  }
  if (target?.id === actor.id) {
    return denied("hierarchy", "Members cannot target themselves with this action.");
  }
  if (target && bot.highestRolePosition <= target.highestRolePosition) {
    return denied("hierarchy", "The target's highest role is not below the bot's highest role.");
  }
  if (
    target &&
    actor.id !== actor.ownerId &&
    actor.highestRolePosition <= target.highestRolePosition
  ) {
    return denied("hierarchy", "The target's highest role is not below your highest role.");
  }
  if (role?.managed) {
    return denied("hierarchy", "Integration-managed roles cannot be changed.");
  }
  if (role && role.position >= bot.highestRolePosition) {
    return denied("hierarchy", "The role is not below the bot's highest role.");
  }
  if (role && actor.id !== actor.ownerId && role.position >= actor.highestRolePosition) {
    return denied("hierarchy", "The role is not below your highest role.");
  }
  return { allowed: true, code: "allowed" };
}

export class MemoryFakePermissionStore implements FakePermissionStore {
  private readonly grants = new Map<string, FakePermissionGrant>();

  async list(
    botId: string,
    guildId: string,
    roleIds?: readonly string[],
  ): Promise<readonly FakePermissionGrant[]> {
    const roles = roleIds ? new Set(roleIds) : undefined;
    return [...this.grants.values()]
      .filter(
        (grant) =>
          grant.botId === botId && grant.guildId === guildId && (!roles || roles.has(grant.roleId)),
      )
      .map((grant) => ({ ...grant }));
  }

  async grant(grant: FakePermissionGrant): Promise<void> {
    const key = normalizePermissionKey(grant.key);
    if (!isFakePermissionKey(key)) {
      throw new Error(`"${grant.key}" is not a fake-permission key.`);
    }
    const normalized = { ...grant, key };
    this.grants.set(this.grantKey(normalized), normalized);
  }

  async revoke(botId: string, guildId: string, roleId: string, key?: string): Promise<number> {
    let removed = 0;
    for (const [id, grant] of this.grants) {
      if (
        grant.botId === botId &&
        grant.guildId === guildId &&
        grant.roleId === roleId &&
        (key === undefined || grant.key === normalizePermissionKey(key))
      ) {
        this.grants.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  private grantKey(grant: FakePermissionGrant): string {
    return `${grant.botId}:${grant.guildId}:${grant.roleId}:${normalizePermissionKey(grant.key)}`;
  }
}
