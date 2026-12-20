import { CommandInputError } from "./errors.js";
import { parseDuration } from "./duration.js";
import type { JsonValue } from "./json.js";
import type {
  CommandArgumentDefinition,
  CommandDefinition,
  CommandFlagDefinition,
} from "./manifest.js";

export interface ParsedCommand {
  command: CommandDefinition;
  args: Readonly<Record<string, unknown>>;
  flags: Readonly<Record<string, unknown>>;
  consumed: number;
}

export interface PrefixTokenization {
  command: string;
  tokens: readonly string[];
}

export function tokenizeCommandLine(input: string): PrefixTokenization {
  const trimmed = input.trim();
  const tokens: string[] = [];
  let buffer = "";
  let quote: "'" | '"' | null = null;
  let escaping = false;

  for (const character of trimmed) {
    if (escaping) {
      buffer += character;
      escaping = false;
      continue;
    }

    if (character === "\\") {
      escaping = true;
      continue;
    }

    if (quote) {
      if (character === quote) {
        quote = null;
      } else {
        buffer += character;
      }
      continue;
    }

    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }

    if (/\s/u.test(character)) {
      if (buffer.length > 0) {
        tokens.push(buffer);
        buffer = "";
      }
      continue;
    }

    buffer += character;
  }

  if (escaping) {
    buffer += "\\";
  }
  if (quote) {
    throw new CommandInputError("The final quoted argument is not closed.", "");
  }
  if (buffer.length > 0) {
    tokens.push(buffer);
  }

  return {
    command: tokens[0]?.toLocaleLowerCase() ?? "",
    tokens,
  };
}

export function formatCommandUsage(command: CommandDefinition): string {
  const parts = [command.path.join(" ")];

  for (const argument of command.arguments ?? []) {
    const label = argument.required ? `<${argument.name}>` : `[${argument.name}]`;
    parts.push(label);
  }
  for (const flag of command.flags ?? []) {
    parts.push(`[--${flag.name}]`);
  }

  return parts.join(" ");
}

export function parseBoolean(value: string, commandName: string): boolean {
  const normalized = value.toLocaleLowerCase();
  if (["true", "yes", "on", "1"].includes(normalized)) {
    return true;
  }
  if (["false", "no", "off", "0"].includes(normalized)) {
    return false;
  }
  throw new CommandInputError(`"${value}" is not a boolean.`, commandName);
}

function parseArgument(
  definition: CommandArgumentDefinition,
  value: string,
  commandName: string,
): unknown {
  if (definition.choices && !definition.choices.includes(value)) {
    throw new CommandInputError(
      `${definition.name} must be one of: ${definition.choices.join(", ")}.`,
      commandName,
    );
  }

  switch (definition.type) {
    case "number": {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) {
        throw new CommandInputError(`${definition.name} must be a number.`, commandName);
      }
      if (definition.min !== undefined && parsed < definition.min) {
        throw new CommandInputError(
          `${definition.name} must be at least ${definition.min}.`,
          commandName,
        );
      }
      if (definition.max !== undefined && parsed > definition.max) {
        throw new CommandInputError(
          `${definition.name} must be at most ${definition.max}.`,
          commandName,
        );
      }
      return parsed;
    }
    case "boolean":
      return parseBoolean(value, commandName);
    case "duration":
      return parseDuration(value);
    case "string":
    case "member":
    case "user":
    case "role":
    case "channel": {
      if (definition.minLength !== undefined && value.length < definition.minLength) {
        throw new CommandInputError(
          `${definition.name} must contain at least ${definition.minLength} characters.`,
          commandName,
        );
      }
      if (definition.maxLength !== undefined && value.length > definition.maxLength) {
        throw new CommandInputError(
          `${definition.name} may contain at most ${definition.maxLength} characters.`,
          commandName,
        );
      }
      return value;
    }
  }
}

function parseFlag(definition: CommandFlagDefinition, value: string, commandName: string): unknown {
  if (definition.choices && !definition.choices.includes(value)) {
    throw new CommandInputError(
      `${definition.name} must be one of: ${definition.choices.join(", ")}.`,
      commandName,
    );
  }

  switch (definition.type) {
    case "boolean":
      return parseBoolean(value, commandName);
    case "number": {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) {
        throw new CommandInputError(`${definition.name} must be a number.`, commandName);
      }
      if (definition.min !== undefined && parsed < definition.min) {
        throw new CommandInputError(
          `${definition.name} must be at least ${definition.min}.`,
          commandName,
        );
      }
      if (definition.max !== undefined && parsed > definition.max) {
        throw new CommandInputError(
          `${definition.name} must be at most ${definition.max}.`,
          commandName,
        );
      }
      return parsed;
    }
    case "string":
      return value;
  }
}

export function parseCommandTokens(
  command: CommandDefinition,
  consumed: number,
  tokens: readonly string[],
): ParsedCommand {
  const commandName = command.path.join(" ");
  const positional: string[] = [];
  const rawFlags = new Map<string, string>();
  const flagDefinitions = new Map((command.flags ?? []).map((flag) => [flag.name, flag]));
  const remaining = tokens.slice(consumed);

  for (let index = 0; index < remaining.length; index += 1) {
    const token = remaining[index];
    if (!token?.startsWith("--")) {
      if (token !== undefined) {
        positional.push(token);
      }
      continue;
    }

    const nameAndValue = token.slice(2).split("=", 2);
    const name = nameAndValue[0] ?? "";
    const definition = flagDefinitions.get(name);
    if (!definition) {
      throw new CommandInputError(`Unknown flag --${name}.`, commandName);
    }

    const explicitValue = nameAndValue[1];
    if (explicitValue !== undefined) {
      rawFlags.set(name, explicitValue);
      continue;
    }

    if (definition.type === "boolean") {
      const next = remaining[index + 1];
      if (
        next !== undefined &&
        !next.startsWith("--") &&
        /^(?:true|false|yes|no|on|off|1|0)$/iu.test(next)
      ) {
        rawFlags.set(name, next);
        index += 1;
      } else {
        rawFlags.set(name, "true");
      }
      continue;
    }

    const value = remaining[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new CommandInputError(`Flag --${name} needs a value.`, commandName);
    }
    rawFlags.set(name, value);
    index += 1;
  }

  const args: Record<string, unknown> = {};
  const argumentDefinitions = command.arguments ?? [];
  let position = 0;

  for (const definition of argumentDefinitions) {
    const isLast = position === argumentDefinitions.length - 1;
    if (position >= positional.length) {
      if (definition.required) {
        throw new CommandInputError(`Missing required argument: ${definition.name}.`, commandName);
      }
      continue;
    }

    const value =
      definition.rest && isLast
        ? positional.slice(position).join(" ")
        : (positional[position] ?? "");
    args[definition.name] = parseArgument(definition, value, commandName);
    position = definition.rest && isLast ? positional.length : position + 1;
  }

  if (position < positional.length) {
    throw new CommandInputError(
      `Too many arguments. Use: ${formatCommandUsage(command)}`,
      commandName,
    );
  }

  const flags: Record<string, unknown> = {};
  for (const definition of command.flags ?? []) {
    if (rawFlags.has(definition.name)) {
      flags[definition.name] = parseFlag(
        definition,
        rawFlags.get(definition.name) ?? "",
        commandName,
      );
    } else if (definition.defaultValue !== undefined) {
      flags[definition.name] = structuredClone(definition.defaultValue) as JsonValue;
    }
  }

  return { command, args, flags, consumed: remaining.length };
}
