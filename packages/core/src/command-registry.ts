import { RegistryConflictError } from "./errors.js";
import { parseCommandTokens, tokenizeCommandLine } from "./command-parser.js";
import type { ParsedCommand } from "./command-parser.js";
import type { CommandDefinition, ModuleManifest } from "./manifest.js";
import type { TextTranslator } from "./localization.js";
import { generateConfigCommands } from "./settings-commands.js";

export interface CommandHelpEntry {
  path: string;
  summary: string;
  description: string;
  aliases: readonly string[];
  usage: string;
  examples: readonly string[];
  permission?: string;
}

export interface SlashOption {
  name: string;
  description: string;
  type: "string" | "number" | "boolean";
  required: boolean;
  choices?: readonly { name: string; value: string }[];
  minValue?: number;
  maxValue?: number;
  minLength?: number;
  maxLength?: number;
}

export interface SlashCommandChild {
  name: string;
  description: string;
  type: "subcommand" | "group";
  options?: readonly SlashCommandChild[] | readonly SlashOption[];
}

export interface SlashCommandPayload {
  name: string;
  description: string;
  options: readonly SlashCommandChild[];
  arguments?: readonly SlashOption[];
}

interface IndexedCommand {
  command: CommandDefinition;
  tokenPath: readonly string[];
}

export class CommandRegistry {
  private readonly indexed = new Map<string, IndexedCommand>();
  private readonly registeredModules = new Map<string, ModuleManifest>();
  private readonly commandModules = new WeakMap<CommandDefinition, string>();
  private readonly configCommands = new WeakSet<CommandDefinition>();

  registerModule(manifest: ModuleManifest): this {
    if (this.registeredModules.has(manifest.id)) {
      throw new RegistryConflictError(`Module "${manifest.id}" is already registered.`);
    }
    this.registeredModules.set(manifest.id, manifest);

    for (const command of manifest.commands ?? []) {
      this.commandModules.set(command, manifest.id);
      this.registerCommand(command);
    }
    for (const command of generateConfigCommands(manifest)) {
      this.configCommands.add(command);
      this.commandModules.set(command, manifest.id);
      this.registerCommand(command);
    }
    return this;
  }

  registerModules(manifests: Iterable<ModuleManifest>): this {
    for (const manifest of manifests) {
      this.registerModule(manifest);
    }
    return this;
  }

  registerCommand(command: CommandDefinition): this {
    const candidates = [command.path.join(" "), ...(command.aliases ?? [])];
    for (const candidate of candidates) {
      const normalized = candidate.trim().toLocaleLowerCase();
      if (this.indexed.has(normalized)) {
        throw new RegistryConflictError(`Command "${normalized}" is already registered.`);
      }
      this.indexed.set(normalized, {
        command,
        tokenPath: normalized.split(/\s+/u),
      });
    }
    return this;
  }

  commands(): readonly CommandDefinition[] {
    const commands = new Map<CommandDefinition, boolean>();
    for (const indexed of this.indexed.values()) {
      commands.set(indexed.command, true);
    }
    return [...commands.keys()];
  }

  find(path: string | readonly string[]): CommandDefinition | undefined {
    const normalized = (typeof path === "string" ? path : path.join(" "))
      .trim()
      .toLocaleLowerCase();
    return this.indexed.get(normalized)?.command;
  }

  findSlash(path: readonly string[], moduleId?: string | null): CommandDefinition | undefined {
    const [root, action] = path;
    if (root === "config" && path.length === 2 && action && moduleId) {
      const command = this.find(["config", moduleId.trim(), action]);
      return command && this.configCommands.has(command) ? command : undefined;
    }
    const command = this.find(path);
    if (!command || command.slashExposure === "hidden" || this.configCommands.has(command)) {
      return undefined;
    }
    return command;
  }

  moduleManifests(): readonly ModuleManifest[] {
    return [...this.registeredModules.values()];
  }

  moduleFor(command: CommandDefinition): string | undefined {
    return this.commandModules.get(command);
  }

  parsePrefix(input: string): ParsedCommand | undefined {
    const { tokens } = tokenizeCommandLine(input);
    if (tokens.length === 0) {
      return undefined;
    }

    const lowerTokens = tokens.map((token) => token.toLocaleLowerCase());
    const matches = [...this.indexed.values()]
      .filter(({ tokenPath }) => tokenPath.every((part, index) => lowerTokens[index] === part))
      .sort((left, right) => right.tokenPath.length - left.tokenPath.length);

    const match = matches[0];
    if (!match) {
      return undefined;
    }

    return parseCommandTokens(match.command, match.tokenPath.length, tokens);
  }

  help(translator: TextTranslator, locale?: string): readonly CommandHelpEntry[] {
    return this.commands().map((command) => {
      const summary = translator.translate(command.summary.key, undefined, locale);
      const description = translator.translate(command.description.key, undefined, locale);
      return {
        path: command.path.join(" "),
        summary: summary === command.summary.key ? command.summary.fallback : summary,
        description:
          description === command.description.key ? command.description.fallback : description,
        aliases: command.aliases ?? [],
        usage: formatUsage(command),
        examples: command.examples ?? [],
        ...(command.permission ? { permission: command.permission } : {}),
      };
    });
  }

  slashCommands(translator: TextTranslator, locale?: string): readonly SlashCommandPayload[] {
    const roots = new Map<string, SlashCommandPayloadBuilder>();
    const configActions = new Set<string>();

    for (const command of this.commands()) {
      if (command.slashExposure === "hidden" || command.path.length > 3) {
        continue;
      }

      // One group per module overflows Discord's 25-option limit. Expose the
      // four shared actions once and resolve the module at dispatch instead.
      if (this.configCommands.has(command)) {
        const action = command.path[2];
        if (!action || configActions.has(action)) continue;
        configActions.add(action);
        const config =
          roots.get("config") ??
          new SlashCommandPayloadBuilder("config", "Manage module settings.");
        roots.set("config", config);
        config.add(
          {
            ...command,
            arguments: [
              {
                name: "module",
                type: "string",
                description: {
                  key: "commands.config.module.description",
                  fallback: "The module ID, such as info or antiraid.",
                },
                required: true,
              },
              ...(command.arguments ?? []),
            ],
          },
          [action],
          translator,
          locale,
        );
        continue;
      }
      const [rootName, ...rest] = command.path;
      const root =
        roots.get(rootName) ??
        new SlashCommandPayloadBuilder(
          rootName,
          translateText(translator, command.description, locale),
        );
      roots.set(rootName, root);
      root.add(command, rest, translator, locale);
    }

    return [...roots.values()]
      .map((root) => root.toPayload())
      .sort((left, right) => left.name.localeCompare(right.name));
  }
}

function translateText(
  translator: TextTranslator,
  text: { key: string; fallback: string },
  locale?: string,
): string {
  const translated = translator.translate(text.key, undefined, locale);
  return translated === text.key ? text.fallback : translated;
}

function formatUsage(command: CommandDefinition): string {
  const parts = [command.path.join(" ")];
  for (const argument of command.arguments ?? []) {
    parts.push(argument.required ? `<${argument.name}>` : `[${argument.name}]`);
  }
  for (const flag of command.flags ?? []) {
    parts.push(`[--${flag.name}]`);
  }
  return parts.join(" ");
}

function commandOptions(
  command: CommandDefinition,
  translator: TextTranslator,
  locale?: string,
): SlashOption[] {
  const argumentOptions = (command.arguments ?? []).map<SlashOption>((argument) => ({
    name: argument.name,
    description: translateText(translator, argument.description, locale).slice(0, 100),
    type: argumentTypeToSlashType(argument.type),
    required: argument.required ?? false,
    ...(argument.choices
      ? {
          choices: argument.choices.map((choice) => ({
            name: choice,
            value: choice,
          })),
        }
      : {}),
    ...(argument.min !== undefined ? { minValue: argument.min } : {}),
    ...(argument.max !== undefined ? { maxValue: argument.max } : {}),
    ...(argument.minLength !== undefined ? { minLength: argument.minLength } : {}),
    ...(argument.maxLength !== undefined ? { maxLength: argument.maxLength } : {}),
  }));

  const flagOptions = (command.flags ?? []).map<SlashOption>((flag) => ({
    name: flag.name,
    description: translateText(translator, flag.description, locale).slice(0, 100),
    type: flag.type,
    required: false,
    ...(flag.choices
      ? {
          choices: flag.choices.map((choice) => ({
            name: choice,
            value: choice,
          })),
        }
      : {}),
    ...(flag.min !== undefined ? { minValue: flag.min } : {}),
    ...(flag.max !== undefined ? { maxValue: flag.max } : {}),
  }));

  return [...argumentOptions, ...flagOptions];
}

function argumentTypeToSlashType(
  type: NonNullable<CommandDefinition["arguments"]>[number]["type"],
): SlashOption["type"] {
  return type === "number" ? "number" : type === "boolean" ? "boolean" : "string";
}

class SlashCommandPayloadBuilder {
  private readonly groups = new Map<string, SlashCommandPayloadBuilder>();
  private readonly leaves: SlashCommandChild[] = [];
  private arguments: SlashOption[] | undefined;
  readonly name: string;
  readonly description: string;

  constructor(name: string, description: string) {
    this.name = name;
    this.description = description;
  }

  add(
    command: CommandDefinition,
    rest: readonly string[],
    translator: TextTranslator,
    locale?: string,
  ): void {
    if (rest.length === 0) {
      if (this.leaves.length > 0 || this.groups.size > 0) {
        throw new RegistryConflictError(
          `Slash command "${this.name}" cannot be both a direct command and a command group.`,
        );
      }
      if (this.arguments) {
        throw new RegistryConflictError(`Slash command "${this.name}" is already registered.`);
      }
      this.arguments = commandOptions(command, translator, locale);
      return;
    }

    if (rest.length === 1) {
      if (this.arguments) {
        throw new RegistryConflictError(
          `Slash command "${this.name}" cannot be both a direct command and a command group.`,
        );
      }
      this.leaves.push({
        name: rest[0] ?? "",
        description: translateText(translator, command.summary, locale).slice(0, 100),
        type: "subcommand",
        options: commandOptions(command, translator, locale),
      });
      return;
    }

    const groupName = rest[0] ?? "";
    const group =
      this.groups.get(groupName) ??
      new SlashCommandPayloadBuilder(
        groupName,
        translateText(translator, command.summary, locale).slice(0, 100),
      );
    this.groups.set(groupName, group);
    group.add(command, rest.slice(1), translator, locale);
  }

  toPayload(): SlashCommandPayload {
    if (this.leaves.some((leaf) => this.groups.has(leaf.name))) {
      throw new RegistryConflictError(
        `Slash command "${this.name}" has a subcommand and a group with the same name.`,
      );
    }
    if (this.arguments && this.groups.size > 0) {
      throw new RegistryConflictError(
        `Slash command "${this.name}" cannot be both a direct command and a command group.`,
      );
    }
    const groups = [...this.groups.values()].map<SlashCommandChild>((group) => ({
      name: group.name,
      description: group.description,
      type: "group",
      options: group.leaves,
    }));

    return {
      name: this.name,
      description: this.description.slice(0, 100),
      options: [...groups, ...this.leaves],
      ...(this.arguments ? { arguments: this.arguments } : {}),
    };
  }
}
