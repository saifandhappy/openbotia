import { tokenizeCommandLine } from "@openbotia/core";

export interface CommandAlias {
  botId: string;
  guildId: string;
  shortcut: string;
  targetPath: string;
  presetArguments: readonly string[];
  creatorId: string;
  createdAt: Date;
  commandExists: boolean;
}

export interface CommandAliasRepository {
  list(botId: string, guildId: string): Promise<readonly CommandAlias[]>;
  get(botId: string, guildId: string, shortcut: string): Promise<CommandAlias | undefined>;
  save(alias: CommandAlias): Promise<void>;
  remove(botId: string, guildId: string, shortcut: string): Promise<void>;
  reset(botId: string, guildId: string): Promise<void>;
}

export interface AliasCatalog {
  commandExists(path: string): boolean;
  builtinNameExists(name: string): boolean;
  currentPrefix(guildId: string): string | Promise<string>;
}

export function validateShortcut(shortcut: string, prefix: string): string {
  const normalized = shortcut.trim().toLocaleLowerCase();
  if (!/^[a-z0-9_-]{1,32}$/u.test(normalized) || !/[a-z0-9]/u.test(normalized)) {
    throw new Error(
      "Aliases must be 1-32 lowercase letters, numbers, dashes or underscores and contain a letter or number.",
    );
  }
  if (normalized === prefix.toLocaleLowerCase()) {
    throw new Error("An alias cannot equal the command prefix.");
  }
  return normalized;
}

export function mergeAliasArguments(
  targetPath: string,
  presetTokens: readonly string[],
  typedTokens: readonly string[],
): readonly string[] {
  const [presetPositionals, presetFlags] = partitionFlags(presetTokens);
  const [typedPositionals, typedFlags] = partitionFlags(typedTokens);
  return [
    ...targetPath.split(/\s+/u).filter(Boolean),
    ...presetPositionals,
    ...typedPositionals,
    ...presetFlags,
    ...typedFlags,
  ];
}

function partitionFlags(tokens: readonly string[]): [string[], string[]] {
  const positionals: string[] = [];
  const flags: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    if (token.startsWith("--")) {
      flags.push(token);
      if (
        !token.includes("=") &&
        index + 1 < tokens.length &&
        !(tokens[index + 1] ?? "").startsWith("--")
      ) {
        flags.push(tokens[index + 1] ?? "");
        index += 1;
      }
    } else {
      positionals.push(token);
    }
  }
  return [positionals, flags];
}

export class CommandAliasService {
  private readonly repository: CommandAliasRepository;
  private readonly catalog: AliasCatalog;
  private readonly maximumAliases: number;
  private readonly now: () => Date;

  constructor(
    repository: CommandAliasRepository,
    catalog: AliasCatalog,
    maximumAliases = 100,
    now: () => Date = () => new Date(),
  ) {
    this.repository = repository;
    this.catalog = catalog;
    this.maximumAliases = maximumAliases;
    this.now = now;
  }

  async add(
    botId: string,
    guildId: string,
    shortcutInput: string,
    targetPath: string,
    presetArgumentsInput: string,
    creatorId: string,
  ): Promise<CommandAlias> {
    const prefix = await this.catalog.currentPrefix(guildId);
    const shortcut = validateShortcut(shortcutInput, prefix);
    if (this.catalog.builtinNameExists(shortcut)) {
      throw new Error(`"${shortcut}" is already a built-in command or alias.`);
    }
    if (!this.catalog.commandExists(targetPath)) {
      throw new Error(`Command "${targetPath}" does not exist.`);
    }
    if (await this.repository.get(botId, guildId, targetPath.trim().split(/\s+/u)[0] ?? "")) {
      throw new Error("Aliases cannot point at another server alias.");
    }
    const aliases = await this.repository.list(botId, guildId);
    if (
      !aliases.some((alias) => alias.shortcut === shortcut) &&
      aliases.length >= this.maximumAliases
    ) {
      throw new Error(`This server may keep at most ${this.maximumAliases} aliases.`);
    }
    const presetArguments = tokenizeCommandLine(presetArgumentsInput).tokens;
    const record: CommandAlias = {
      botId,
      guildId,
      shortcut,
      targetPath: targetPath.trim().toLocaleLowerCase(),
      presetArguments,
      creatorId,
      createdAt: this.now(),
      commandExists: true,
    };
    await this.repository.save(record);
    return structuredClone(record);
  }

  async remove(botId: string, guildId: string, shortcut: string): Promise<void> {
    await this.repository.remove(botId, guildId, shortcut.toLocaleLowerCase());
  }

  async reset(botId: string, guildId: string): Promise<void> {
    await this.repository.reset(botId, guildId);
  }

  async list(botId: string, guildId: string): Promise<readonly CommandAlias[]> {
    return (await this.repository.list(botId, guildId)).map((alias) => ({
      ...alias,
      commandExists: this.catalog.commandExists(alias.targetPath),
    }));
  }

  async view(botId: string, guildId: string, shortcut: string): Promise<CommandAlias | undefined> {
    const alias = await this.repository.get(botId, guildId, shortcut.toLocaleLowerCase());
    return alias
      ? { ...alias, commandExists: this.catalog.commandExists(alias.targetPath) }
      : undefined;
  }

  async resolve(
    botId: string,
    guildId: string,
    input: string,
  ): Promise<{ command: string; tokens: readonly string[] } | undefined> {
    const tokens = tokenizeCommandLine(input).tokens;
    const shortcut = tokens[0]?.toLocaleLowerCase();
    if (!shortcut) return undefined;
    if (this.catalog.builtinNameExists(shortcut)) return undefined;
    const alias = await this.repository.get(botId, guildId, shortcut);
    if (!alias) return undefined;
    if (!this.catalog.commandExists(alias.targetPath)) {
      throw new Error(`Alias "${shortcut}" points to a command that no longer exists.`);
    }
    return {
      command: alias.targetPath,
      tokens: mergeAliasArguments(alias.targetPath, alias.presetArguments, tokens.slice(1)),
    };
  }
}

export class MemoryCommandAliasRepository implements CommandAliasRepository {
  private readonly aliases = new Map<string, CommandAlias>();

  async list(botId: string, guildId: string): Promise<readonly CommandAlias[]> {
    return structuredClone(
      [...this.aliases.values()].filter(
        (alias) => alias.botId === botId && alias.guildId === guildId,
      ),
    );
  }

  async get(botId: string, guildId: string, shortcut: string): Promise<CommandAlias | undefined> {
    const alias = this.aliases.get(`${botId}:${guildId}:${shortcut}`);
    return alias ? structuredClone(alias) : undefined;
  }

  async save(alias: CommandAlias): Promise<void> {
    this.aliases.set(`${alias.botId}:${alias.guildId}:${alias.shortcut}`, structuredClone(alias));
  }

  async remove(botId: string, guildId: string, shortcut: string): Promise<void> {
    this.aliases.delete(`${botId}:${guildId}:${shortcut}`);
  }

  async reset(botId: string, guildId: string): Promise<void> {
    for (const key of this.aliases.keys()) {
      if (key.startsWith(`${botId}:${guildId}:`)) this.aliases.delete(key);
    }
  }
}
