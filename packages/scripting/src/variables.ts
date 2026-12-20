import type { ScriptContext } from "./types.js";

const TOKEN_PREFIX = "\uE000OPENBOTIA";
const TOKEN_SUFFIX = "\uE001";

export interface ProtectedVariables {
  text: string;
  restore(value: string): string;
}

export function lookupVariable(name: string, context: ScriptContext): unknown {
  const variables = context.variables ?? {};
  if (name in variables) {
    return variables[name];
  }

  let cursor: unknown = variables;
  for (const part of name.split(".")) {
    if (typeof cursor !== "object" || cursor === null || !(part in cursor)) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return cursor;
}

export function protectVariables(source: string, context: ScriptContext): ProtectedVariables {
  const values: string[] = [];
  const text = source.replace(
    /\{([A-Za-z][\w.]*)(?::(upper|lower|title|ordinal|comma|R|F|D|T|f|t))?\}/gu,
    (token, name: string, format: string | undefined) => {
      const rawValue = lookupVariable(name, context);
      if (rawValue === undefined) {
        return token;
      }
      const index = values.push(formatVariable(rawValue, format, context));
      return `${TOKEN_PREFIX}${index - 1}${TOKEN_SUFFIX}`;
    },
  );

  return {
    text,
    restore(value: string): string {
      return value.replace(
        new RegExp(`${TOKEN_PREFIX}(\\d+)${TOKEN_SUFFIX}`, "gu"),
        (token, indexText: string) => values[Number(indexText)] ?? token,
      );
    },
  };
}

function formatVariable(
  value: unknown,
  format: string | undefined,
  context: ScriptContext,
): string {
  let text = stringify(value);
  if (format === "upper") {
    text = text.toLocaleUpperCase("en-US");
  } else if (format === "lower") {
    text = text.toLocaleLowerCase("en-US");
  } else if (format === "title") {
    text = text.replace(/\b\p{L}/gu, (character) => character.toLocaleUpperCase("en-US"));
  } else if (format === "ordinal") {
    const number = Number(value);
    text = Number.isFinite(number) ? `${number}${ordinalSuffix(number)}` : text;
  } else if (format === "comma") {
    const number = Number(value);
    text = Number.isFinite(number) ? number.toLocaleString("en-US") : text;
  } else if (format && value !== undefined) {
    const date = value instanceof Date ? value : new Date(value as string | number);
    if (!Number.isNaN(date.getTime())) {
      const timestamp = Math.floor(date.getTime() / 1_000);
      text = `<t:${timestamp}:${format}>`;
    } else if (format === "R" && context.now) {
      text = `<t:${Math.floor(context.now.getTime() / 1_000)}:R>`;
    }
  }

  return sanitizeMemberValue(text);
}

function stringify(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return value == null ? "" : JSON.stringify(value);
}

function ordinalSuffix(number: number): string {
  const absolute = Math.abs(Math.trunc(number));
  const lastTwo = absolute % 100;
  if (lastTwo >= 11 && lastTwo <= 13) {
    return "th";
  }
  switch (absolute % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

function sanitizeMemberValue(value: string): string {
  return value
    .replaceAll("@everyone", "@\u200Beveryone")
    .replaceAll("@here", "@\u200Bhere")
    .replace(/<@&(\d+)>/gu, "<@\u200B&$1>")
    .replace(/<@!?(\d+)>/gu, "<@\u200B$1>");
}
