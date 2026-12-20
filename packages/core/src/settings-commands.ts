import type { JsonValue } from "./json.js";
import type {
  CommandContext,
  CommandDefinition,
  ModuleManifest,
  SettingDefinition,
} from "./manifest.js";
import type { TextTranslator } from "./localization.js";
import type { SettingsTarget } from "./settings-store.js";

export interface GeneratedSettingContract {
  key: string;
  shortKey: string;
  type: string;
  defaultValue: JsonValue;
  scope: SettingDefinition["scope"];
  sensitive: boolean;
  permission?: string;
  entitlement?: string;
}

export interface GeneratedConfigContract {
  moduleId: string;
  settings: readonly GeneratedSettingContract[];
  commands: readonly string[];
}

interface CommandSettingsRegistry {
  definition(key: string): SettingDefinition | undefined;
  get(target: SettingsTarget, key: string): Promise<JsonValue>;
  set(
    target: SettingsTarget,
    key: string,
    value: unknown,
    context: {
      actor: { id: string; kind: "member" | "system" | "api" | "assistant" };
      source: string;
    },
  ): Promise<unknown>;
  reset(
    target: SettingsTarget,
    key: string,
    context: {
      actor: { id: string; kind: "member" | "system" | "api" | "assistant" };
      source: string;
    },
  ): Promise<unknown>;
}

const SETTING_KEY_ARGUMENT = {
  name: "setting",
  description: {
    key: "commands.config.setting.description",
    fallback: "The setting key.",
  },
  type: "string" as const,
  required: true,
};

export function generateConfigContract(manifest: ModuleManifest): GeneratedConfigContract {
  const settings = (manifest.settings ?? []).map((setting) => ({
    key: setting.key,
    shortKey: shortSettingKey(manifest.id, setting.key),
    type: setting.type,
    defaultValue: structuredClone(setting.defaultValue),
    scope: setting.scope,
    sensitive: setting.sensitive === true,
    ...(setting.permission !== undefined ? { permission: setting.permission } : {}),
    ...(setting.entitlement !== undefined ? { entitlement: setting.entitlement } : {}),
  }));
  return {
    moduleId: manifest.id,
    settings,
    commands: settings.length
      ? [
          `config ${manifest.id}`,
          `config ${manifest.id} list`,
          `config ${manifest.id} get <setting>`,
          `config ${manifest.id} set <setting> <value>`,
          `config ${manifest.id} reset <setting>`,
        ]
      : [],
  };
}

export function generateConfigCommands(manifest: ModuleManifest): readonly CommandDefinition[] {
  const settings = manifest.settings ?? [];
  if (settings.length === 0) {
    return [];
  }

  // Listing reads every setting. For individual operations check the selected key.
  const permissions = new Set(settings.map(settingPermission).filter((key) => key !== undefined));
  const [firstPermission] = permissions;
  const permission = permissions.size > 1 ? "administrator" : firstPermission;
  const common = {
    scope: "guild" as const,
    ...(permission !== undefined ? { permission } : {}),
  };
  const individual = {
    ...common,
    permissionForArgs: (args: CommandContext["args"]) =>
      settingPermission(requireSetting(manifest, String(args["setting"]))),
  };

  return [
    {
      ...common,
      path: ["config", manifest.id, "list"],
      aliases: [`config ${manifest.id}`],
      summary: {
        key: "commands.config.list.summary",
        fallback: "List module settings.",
      },
      description: {
        key: "commands.config.list.description",
        fallback: `Lists the generated ${manifest.id} settings.`,
      },
      examples: [`config ${manifest.id}`],
      handler: listSettings(manifest),
    },
    {
      ...individual,
      path: ["config", manifest.id, "get"],
      summary: {
        key: "commands.config.get.summary",
        fallback: "Read a module setting.",
      },
      description: {
        key: "commands.config.get.description",
        fallback: `Reads one generated ${manifest.id} setting.`,
      },
      arguments: [SETTING_KEY_ARGUMENT],
      examples: [
        `config ${manifest.id} get ${shortSettingKey(manifest.id, settings[0]?.key ?? "")}`,
      ],
      handler: getSetting(manifest),
    },
    {
      ...individual,
      path: ["config", manifest.id, "set"],
      summary: {
        key: "commands.config.set.summary",
        fallback: "Change a module setting.",
      },
      description: {
        key: "commands.config.set.description",
        fallback: `Validates and changes one generated ${manifest.id} setting.`,
      },
      arguments: [
        SETTING_KEY_ARGUMENT,
        {
          name: "value",
          description: {
            key: "commands.config.value.description",
            fallback: "The new value.",
          },
          type: "string",
          required: true,
          rest: true,
        },
      ],
      examples: [
        `config ${manifest.id} set ${shortSettingKey(manifest.id, settings[0]?.key ?? "")} <value>`,
      ],
      handler: setSetting(manifest),
    },
    {
      ...individual,
      path: ["config", manifest.id, "reset"],
      summary: {
        key: "commands.config.reset.summary",
        fallback: "Reset a module setting.",
      },
      description: {
        key: "commands.config.reset.description",
        fallback: `Restores one generated ${manifest.id} setting to its default.`,
      },
      arguments: [SETTING_KEY_ARGUMENT],
      handler: resetSetting(manifest),
    },
  ];
}

function listSettings(
  manifest: ModuleManifest,
): (context: CommandContext) => Promise<{ content: string; ephemeral?: boolean }> {
  return async (context) => {
    const registry = settingsRegistry(context);
    const lines: string[] = [];
    for (const setting of manifest.settings ?? []) {
      const key = shortSettingKey(manifest.id, setting.key);
      if (setting.sensitive) {
        lines.push(`${key}: [redacted]`);
      } else {
        const value = await registry.get(settingsTarget(context, setting), setting.key);
        lines.push(`${key}: ${formatSettingValue(value)}`);
      }
    }
    return { content: lines.join("\n"), ephemeral: context.transport === "slash" };
  };
}

function getSetting(
  manifest: ModuleManifest,
): (context: CommandContext) => Promise<{ content: string; ephemeral?: boolean }> {
  return async (context) => {
    const setting = requireSetting(manifest, String(context.args["setting"]));
    const target = settingsTarget(context, setting);
    const registry = settingsRegistry(context);
    const value = setting.sensitive
      ? "[redacted]"
      : formatSettingValue(await registry.get(target, setting.key));
    return {
      content: `${shortSettingKey(manifest.id, setting.key)}: ${value}`,
      ephemeral: context.transport === "slash",
    };
  };
}

function setSetting(
  manifest: ModuleManifest,
): (context: CommandContext) => Promise<{ content: string; ephemeral?: boolean }> {
  return async (context) => {
    const setting = requireSetting(manifest, String(context.args["setting"]));
    const raw = String(context.args["value"]);
    await settingsRegistry(context).set(
      settingsTarget(context, setting),
      setting.key,
      parseSettingValue(raw, setting),
      writeContext(context),
    );
    return {
      content: translate(
        context,
        "commands.config.updated.reply",
        { setting: shortSettingKey(manifest.id, setting.key) },
        `Updated ${shortSettingKey(manifest.id, setting.key)}.`,
      ),
      ephemeral: context.transport === "slash",
    };
  };
}

function resetSetting(
  manifest: ModuleManifest,
): (context: CommandContext) => Promise<{ content: string; ephemeral?: boolean }> {
  return async (context) => {
    const setting = requireSetting(manifest, String(context.args["setting"]));
    await settingsRegistry(context).reset(
      settingsTarget(context, setting),
      setting.key,
      writeContext(context),
    );
    return {
      content: translate(
        context,
        "commands.config.reset.reply",
        { setting: shortSettingKey(manifest.id, setting.key) },
        `Reset ${shortSettingKey(manifest.id, setting.key)} to its default.`,
      ),
      ephemeral: context.transport === "slash",
    };
  };
}

function settingsRegistry(context: CommandContext): CommandSettingsRegistry {
  const registry = context.services["settings"];
  if (
    !registry ||
    typeof registry !== "object" ||
    !("get" in registry) ||
    !("set" in registry) ||
    !("reset" in registry)
  ) {
    throw new Error("The generated config command requires the settings registry service.");
  }
  return registry as CommandSettingsRegistry;
}

function settingPermission(setting: SettingDefinition): string | undefined {
  return setting.permission ?? (setting.scope === "guild" ? "manage_server" : undefined);
}

function settingsTarget(context: CommandContext, setting: SettingDefinition): SettingsTarget {
  if (!context.guildId) {
    throw new Error("Generated config commands are only available in servers.");
  }
  const target = { botId: context.botId, guildId: context.guildId };
  if (setting.scope === "member" || setting.scope === "user") {
    return { ...target, scopeId: context.actorId };
  }
  if (setting.scope === "channel" && context.channelId) {
    return { ...target, scopeId: context.channelId };
  }
  if (setting.scope !== "guild") {
    throw new Error(`The ${setting.scope} scope requires an explicit target.`);
  }
  return target;
}

function requireSetting(manifest: ModuleManifest, requested: string): SettingDefinition {
  const normalized = requested.trim().toLocaleLowerCase();
  const setting = (manifest.settings ?? []).find(
    (candidate) =>
      candidate.key.toLocaleLowerCase() === normalized ||
      shortSettingKey(manifest.id, candidate.key).toLocaleLowerCase() === normalized,
  );
  if (!setting) {
    throw new Error(
      `Unknown setting "${requested}" for ${manifest.id}. Use: ${(manifest.settings ?? [])
        .map((candidate) => shortSettingKey(manifest.id, candidate.key))
        .join(", ")}.`,
    );
  }
  return setting;
}

function parseSettingValue(value: string, definition: SettingDefinition): unknown {
  if (definition.type === "boolean") {
    const normalized = value.toLocaleLowerCase();
    if (["true", "yes", "on", "1"].includes(normalized)) {
      return true;
    }
    if (["false", "no", "off", "0"].includes(normalized)) {
      return false;
    }
    return value;
  }
  if (
    definition.type === "number" ||
    value.startsWith("{") ||
    value.startsWith("[") ||
    /^(?:true|false|null)$/u.test(value)
  ) {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }
  return value;
}

function formatSettingValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

function shortSettingKey(moduleId: string, key: string): string {
  return key.startsWith(`${moduleId}.`) ? key.slice(moduleId.length + 1) : key;
}

function writeContext(context: CommandContext) {
  return {
    actor: { id: context.actorId, kind: "member" as const },
    source: context.transport === "slash" ? "discord-slash" : "discord-prefix",
  };
}

function translate(
  context: CommandContext,
  key: string,
  variables: Readonly<Record<string, unknown>>,
  fallback: string,
): string {
  const translator = context.services["translator"] as TextTranslator | undefined;
  if (!translator) {
    return fallback;
  }
  const translated = translator.translate(key, variables, context.locale);
  return translated === key ? fallback : translated;
}
