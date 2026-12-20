import type { ZodType } from "zod";

import type { JsonValue } from "./json.js";
import type { LocalizedText } from "./localization.js";
import type { SpecialPermissionGate } from "./permissions.js";

export type CommandTransport = "prefix" | "slash";
export type CommandScope = "guild" | "dm" | "both";
export type CommandArgumentType =
  "string" | "number" | "boolean" | "member" | "user" | "role" | "channel" | "duration";

export interface CommandReply {
  content: string;
  ephemeral?: boolean;
}

export interface CommandContext {
  botId: string;
  guildId?: string;
  channelId?: string;
  actorId: string;
  transport: CommandTransport;
  args: Readonly<Record<string, unknown>>;
  flags: Readonly<Record<string, unknown>>;
  locale?: string;
  services: Readonly<Record<string, unknown>>;
}

export interface CommandArgumentDefinition {
  name: string;
  description: LocalizedText;
  type: CommandArgumentType;
  required?: boolean;
  rest?: boolean;
  choices?: readonly string[];
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
}

export interface CommandFlagDefinition {
  name: string;
  description: LocalizedText;
  type: "string" | "number" | "boolean";
  defaultValue?: JsonValue;
  choices?: readonly string[];
  min?: number;
  max?: number;
}

export interface CommandDefinition {
  path: readonly [string, ...string[]];
  aliases?: readonly string[];
  summary: LocalizedText;
  description: LocalizedText;
  arguments?: readonly CommandArgumentDefinition[];
  flags?: readonly CommandFlagDefinition[];
  permission?: string;
  permissionForArgs?: (args: CommandContext["args"]) => string | undefined;
  botPermissions?: readonly string[];
  specialGates?: readonly SpecialPermissionGate[];
  entitlement?: string;
  scope: CommandScope;
  cooldownMs?: number;
  slashExposure?: "normal" | "hidden";
  examples?: readonly string[];
  handler: (context: CommandContext) => Promise<CommandReply | void>;
}

export type SettingScope = "guild" | "channel" | "role" | "member" | "user";

export interface SettingDefinition {
  key: string;
  type: string;
  schema: ZodType;
  defaultValue: JsonValue;
  label: LocalizedText;
  help: LocalizedText;
  scope: SettingScope;
  permission?: string;
  sensitive?: boolean;
  entitlement?: string;
  onChanged?: (value: JsonValue, context: { source: string }) => Promise<void> | void;
}

export interface CollectionDefinition {
  name: string;
  itemSchema: ZodType;
  uniqueKey: string;
  label: LocalizedText;
  help: LocalizedText;
  limitEntitlement?: string;
  overLimit: "pause";
}

export interface EventContext {
  botId: string;
  moduleId: string;
  guildId?: string;
  services: Readonly<Record<string, unknown>>;
}

export interface EventDefinition {
  name: string;
  order: number;
  handler: (event: unknown, context: EventContext) => Promise<void>;
}

export interface EntitlementDefinition {
  key: string;
  type: "switch" | "count" | "number";
  defaultValue: JsonValue | "unlimited";
  description: LocalizedText;
}

export interface ModuleJobDefinition {
  type: string;
  queue: "timed" | "bulk" | "feeds" | "media" | "outbound" | "ai" | "maintenance" | string;
  description: LocalizedText;
  maxAttempts?: number;
  handler?: (job: {
    id: string;
    type: string;
    payload: Readonly<Record<string, JsonValue>>;
    attempts: number;
  }) => Promise<void> | void;
}

export interface ModuleDataDeclaration {
  name: string;
  purpose: string;
  retention: string;
  scope: "guild" | "user" | "both" | "instance";
  onGuildDelete: "delete" | "anonymize" | "retain";
  onUserDelete: "delete" | "anonymize" | "retain";
}

export interface ModuleRetention {
  category: string;
  stores: "configuration" | "operational" | "message" | "none";
  retention: string;
}

export interface ModuleManifest {
  id: string;
  name: LocalizedText;
  description: LocalizedText;
  defaultEnabled: boolean;
  commands?: readonly CommandDefinition[];
  settings?: readonly SettingDefinition[];
  events?: readonly EventDefinition[];
  collections?: readonly CollectionDefinition[];
  entitlements?: readonly EntitlementDefinition[];
  jobs?: readonly ModuleJobDefinition[];
  data?: readonly ModuleDataDeclaration[];
  variables?: readonly string[];
  intents?: readonly string[];
  permissions?: readonly string[];
  retention: ModuleRetention;
}
