import { toJSONSchema } from "zod";

import type {
  CommandDefinition,
  LocalizedText,
  ModuleManifest,
  SettingDefinition,
} from "@openbotia/core";
import type {
  JsonValue,
  ManifestDocument,
  WebCommand,
  WebModule,
  WebSetting,
} from "@openbotia/sdk";

export class ManifestSerializationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManifestSerializationError";
  }
}

export function serializeModuleManifests(manifests: readonly ModuleManifest[]): ManifestDocument {
  const moduleIds = new Set<string>();
  const settingKeys = new Set<string>();
  const modules = manifests.map((manifest) => {
    if (moduleIds.has(manifest.id)) {
      throw new ManifestSerializationError(`Duplicate module id "${manifest.id}".`);
    }
    moduleIds.add(manifest.id);
    for (const setting of manifest.settings ?? []) {
      if (settingKeys.has(setting.key)) {
        throw new ManifestSerializationError(`Duplicate setting key "${setting.key}".`);
      }
      settingKeys.add(setting.key);
    }
    return serializeModule(manifest);
  });

  return {
    schemaVersion: 1,
    modules,
  };
}

export function serializeModule(manifest: ModuleManifest): WebModule {
  return {
    id: manifest.id,
    name: text(manifest.name),
    description: text(manifest.description),
    defaultEnabled: manifest.defaultEnabled,
    commands: (manifest.commands ?? []).map((command) => serializeCommand(manifest.id, command)),
    settings: (manifest.settings ?? []).map(serializeSetting),
    retention: { ...manifest.retention },
  };
}

export function serializeCommand(moduleId: string, command: CommandDefinition): WebCommand {
  return {
    path: command.path.join(" "),
    moduleId,
    aliases: [...(command.aliases ?? [])],
    summary: text(command.summary),
    description: text(command.description),
    arguments: (command.arguments ?? []).map((argument) => ({
      name: argument.name,
      description: text(argument.description),
      type: argument.type,
      required: argument.required === true,
      rest: argument.rest === true,
      choices: [...(argument.choices ?? [])],
      ...(argument.minLength !== undefined ? { minLength: argument.minLength } : {}),
      ...(argument.maxLength !== undefined ? { maxLength: argument.maxLength } : {}),
      ...(argument.min !== undefined ? { min: argument.min } : {}),
      ...(argument.max !== undefined ? { max: argument.max } : {}),
    })),
    flags: (command.flags ?? []).map((flag) => ({
      name: flag.name,
      description: text(flag.description),
      type: flag.type,
      choices: [...(flag.choices ?? [])],
      ...(flag.defaultValue !== undefined ? { defaultValue: flag.defaultValue } : {}),
      ...(flag.min !== undefined ? { min: flag.min } : {}),
      ...(flag.max !== undefined ? { max: flag.max } : {}),
    })),
    ...(command.permission !== undefined ? { permission: command.permission } : {}),
    botPermissions: [...(command.botPermissions ?? [])],
    scope: command.scope,
    ...(command.cooldownMs !== undefined ? { cooldownMs: command.cooldownMs } : {}),
    slash: command.slashExposure !== "hidden",
    examples: [...(command.examples ?? [])],
  };
}

export function serializeSetting(setting: SettingDefinition): WebSetting {
  let schema: Record<string, unknown>;
  try {
    schema = toJSONSchema(setting.schema) as Record<string, unknown>;
  } catch (error) {
    throw new ManifestSerializationError(
      `Setting "${setting.key}" cannot be represented as JSON Schema: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  if (!isJsonValue(setting.defaultValue)) {
    throw new ManifestSerializationError(
      `Setting "${setting.key}" has a default that is not JSON serializable.`,
    );
  }

  return {
    key: setting.key,
    type: setting.type,
    label: text(setting.label),
    help: text(setting.help),
    scope: setting.scope,
    ...(setting.permission !== undefined ? { permission: setting.permission } : {}),
    sensitive: setting.sensitive === true,
    ...(!setting.sensitive ? { defaultValue: structuredClone(setting.defaultValue) } : {}),
    schema: structuredClone(schema),
  };
}

export function commandSearchText(command: WebCommand): string {
  return [
    command.path,
    ...command.aliases,
    command.summary,
    command.description,
    command.permission ?? "",
    ...command.arguments.flatMap((argument) => [argument.name, argument.description]),
    ...command.flags.flatMap((flag) => [flag.name, flag.description]),
  ]
    .join(" ")
    .toLocaleLowerCase();
}

function text(value: LocalizedText): string {
  return value.fallback;
}

function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  if (typeof value !== "object") {
    return false;
  }
  return Object.entries(value).every(
    ([key, item]) => key.length > 0 && isJsonValue(item) && !key.startsWith("__"),
  );
}
