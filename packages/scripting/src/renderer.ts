import { evaluateConditionals } from "./conditionals.js";
import type {
  RenderedButton,
  RenderedComponent,
  RenderedEmbed,
  RenderedMessage,
  ScriptContext,
  ScriptValidationIssue,
  ScriptValidationResult,
} from "./types.js";
import { ScriptValidationError } from "./types.js";
import { protectVariables } from "./variables.js";

const PART_PATTERN =
  /\{(embed|content|title|description|colour|color|url|author|footer|thumbnail|image|field|timestamp|button|delete)(?::([^{}]*))?\}/gu;
const MAX_SCRIPT_LENGTH = 12_000;
const MAX_INCLUDE_DEPTH = 10;

export function renderScript(source: string, context: ScriptContext = {}): RenderedMessage {
  const result = processScript(source, context, false);
  if (!result.valid || !result.message) {
    throw new ScriptValidationError(result.issues);
  }
  return result.message;
}

export function validateScript(
  source: string,
  context: ScriptContext = {},
): ScriptValidationResult {
  return processScript(source, context, true);
}

function processScript(
  source: string,
  context: ScriptContext,
  reportUnknownParts: boolean,
): ScriptValidationResult {
  const issues: ScriptValidationIssue[] = [];
  if (source.length > MAX_SCRIPT_LENGTH) {
    return failure([
      {
        part: "script",
        message: `The script is longer than ${MAX_SCRIPT_LENGTH} characters.`,
      },
    ]);
  }

  let message: RenderedMessage;
  try {
    const expanded = expandIncludes(source, context, []);
    const evaluated = evaluateConditionals(expanded, context);
    const protectedVariables = protectVariables(evaluated, context);
    const normalized = protectedVariables.text.replace(/\$\s*v\s*(?=\{)/giu, "").trim();
    if (reportUnknownParts) {
      findUnknownParts(normalized, issues);
    }
    message = normalized.startsWith("{cv2}")
      ? renderComponentsV2(normalized.slice("{cv2}".length), protectedVariables.restore, issues)
      : renderClassic(normalized, protectedVariables.restore, context, issues);
  } catch (error) {
    issues.push({
      part: "script",
      message: error instanceof Error ? error.message : String(error),
    });
    return failure(issues);
  }

  validateRenderedMessage(message, issues);
  return issues.length === 0 ? { valid: true, issues, message } : failure(issues, message);
}

function renderClassic(
  source: string,
  restore: (value: string) => string,
  context: ScriptContext,
  issues: ScriptValidationIssue[],
): RenderedMessage {
  const embeds: RenderedEmbed[] = [];
  const rows: Array<{ type: "action-row"; components: RenderedButton[] }> = [];
  let content = "";
  let activeEmbed: RenderedEmbed | undefined;
  let activeRow: RenderedButton[] | undefined;
  let deleteAfterSeconds: number | undefined;
  let cursor = 0;

  for (const match of source.matchAll(PART_PATTERN)) {
    const index = match.index;
    if (index === undefined) {
      continue;
    }
    appendPlainText(source.slice(cursor, index));
    const part = match[1] ?? "";
    const value = restore((match[2] ?? "").trim());
    cursor = index + match[0].length;

    switch (part) {
      case "embed":
        activeEmbed = {};
        embeds.push(activeEmbed);
        break;
      case "content":
        content += value;
        break;
      case "title":
        ensureEmbed("title", part);
        if (activeEmbed) {
          activeEmbed.title = value;
        }
        break;
      case "description":
        ensureEmbed("description", part);
        if (activeEmbed) {
          activeEmbed.description = `${activeEmbed.description ?? ""}${value}`;
        }
        break;
      case "url":
        ensureEmbed("url", part);
        if (activeEmbed) {
          activeEmbed.url = value;
          validateUrl(value, "url", issues);
        }
        break;
      case "colour":
      case "color":
        ensureEmbed("color", part);
        if (activeEmbed) {
          activeEmbed.color = parseColor(value, issues);
        }
        break;
      case "author": {
        ensureEmbed("author", part);
        const [name, iconUrl, url] = splitParts(value);
        if (activeEmbed) {
          activeEmbed.author = {
            name: name ?? "",
            ...(iconUrl ? { iconUrl } : {}),
            ...(url ? { url } : {}),
          };
        }
        if (iconUrl) {
          validateUrl(iconUrl, "author icon", issues);
        }
        if (url) {
          validateUrl(url, "author URL", issues);
        }
        break;
      }
      case "footer": {
        ensureEmbed("footer", part);
        const [text, iconUrl] = splitParts(value);
        if (activeEmbed) {
          activeEmbed.footer = {
            text: text ?? "",
            ...(iconUrl ? { iconUrl } : {}),
          };
        }
        if (iconUrl) {
          validateUrl(iconUrl, "footer icon", issues);
        }
        break;
      }
      case "thumbnail":
        ensureEmbed("thumbnail", part);
        validateUrl(value, part, issues);
        if (activeEmbed) {
          activeEmbed.thumbnail = { url: value };
        }
        break;
      case "image":
        ensureEmbed("image", part);
        validateUrl(value, part, issues);
        if (activeEmbed) {
          activeEmbed.image = { url: value };
        }
        break;
      case "field": {
        ensureEmbed("field", part);
        const [name, fieldValue, inline] = splitParts(value);
        activeEmbed?.fields?.push({
          name: name ?? "",
          value: fieldValue ?? "",
          ...(inline ? { inline: isInline(inline) } : {}),
        });
        if (activeEmbed && !activeEmbed.fields) {
          activeEmbed.fields = [
            {
              name: name ?? "",
              value: fieldValue ?? "",
              ...(inline ? { inline: isInline(inline) } : {}),
            },
          ];
        }
        break;
      }
      case "timestamp":
        ensureEmbed("timestamp", part);
        if (activeEmbed) {
          activeEmbed.timestamp = (context.now ?? new Date()).toISOString();
        }
        break;
      case "button": {
        const [label, target, emoji, style, disabled] = splitParts(value);
        const button: RenderedButton = {
          type: "button",
          label: label ?? "",
          target: target ?? "",
          style: parseButtonStyle(style),
          ...(emoji ? { emoji } : {}),
          ...(disabled ? { disabled: isInline(disabled) } : {}),
        };
        if (button.style === "link") {
          validateUrl(button.target, "button URL", issues);
        }
        if (!activeRow) {
          activeRow = [];
          rows.push({ type: "action-row", components: activeRow });
        }
        activeRow.push(button);
        if (activeRow.length === 5) {
          activeRow = undefined;
        }
        break;
      }
      case "delete":
        deleteAfterSeconds = Number(value);
        if (!Number.isInteger(deleteAfterSeconds) || deleteAfterSeconds < 0) {
          issues.push({ part, message: "Delete delay must be a non-negative integer." });
        }
        break;
    }
  }
  appendPlainText(source.slice(cursor));

  return {
    mode: "classic",
    ...(content ? { content: restore(content) } : {}),
    ...(embeds.length > 0 ? { embeds } : {}),
    ...(rows.length > 0 ? { components: rows } : {}),
    ...(deleteAfterSeconds !== undefined ? { deleteAfterSeconds } : {}),
  };

  function appendPlainText(value: string): void {
    const plain = restore(value).trim();
    if (plain.length === 0) {
      return;
    }
    if (activeEmbed) {
      activeEmbed.description = `${activeEmbed.description ?? ""}${plain}`;
    } else {
      content += plain;
    }
  }

  function ensureEmbed(_kind: string, part: string): void {
    if (activeEmbed) {
      return;
    }
    issues.push({ part, message: "Start an embed with {embed} before using this part." });
    activeEmbed = {};
    embeds.push(activeEmbed);
  }
}

function renderComponentsV2(
  source: string,
  restore: (value: string) => string,
  issues: ScriptValidationIssue[],
): RenderedMessage {
  const root: RenderedComponent[] = [];
  const stack: Array<{
    kind: "root" | "container" | "section" | "actionrow";
    values: RenderedComponent[];
  }> = [{ kind: "root", values: root }];
  const tokenPattern =
    /\{(container|\/container|section|\/section|text|separator|gallery|actionrow|\/actionrow|button|select|option)(?::([^{}]*))?\}/gu;
  let lastSelect: Extract<RenderedComponent, { type: "select" }> | undefined;
  let cursor = 0;

  for (const match of source.matchAll(tokenPattern)) {
    const index = match.index;
    if (index === undefined) {
      continue;
    }
    appendText(source.slice(cursor, index));
    const part = match[1] ?? "";
    const value = restore((match[2] ?? "").trim());
    cursor = index + match[0].length;
    const current = stack.at(-1)?.values ?? root;

    if (part === "container") {
      const color = value ? parseColor(value, issues) : undefined;
      const component: Extract<RenderedComponent, { type: "container" }> = {
        type: "container",
        components: [],
        ...(color !== undefined ? { accentColor: color } : {}),
      };
      current.push(component);
      stack.push({ kind: "container", values: component.components });
    } else if (part === "/container") {
      close("container", part);
    } else if (part === "section") {
      const component: Extract<RenderedComponent, { type: "section" }> = {
        type: "section",
        components: [],
      };
      current.push(component);
      stack.push({ kind: "section", values: component.components });
    } else if (part === "/section") {
      close("section", part);
    } else if (part === "text") {
      current.push({ type: "text", content: value });
    } else if (part === "separator") {
      current.push({ type: "separator" });
    } else if (part === "gallery") {
      current.push({
        type: "gallery",
        urls: splitParts(value).filter((url) => {
          validateUrl(url, "gallery URL", issues);
          return url.length > 0;
        }),
      });
    } else if (part === "actionrow") {
      const row: Extract<RenderedComponent, { type: "action-row" }> = {
        type: "action-row",
        components: [],
      };
      current.push(row);
      stack.push({ kind: "actionrow", values: row.components });
    } else if (part === "/actionrow") {
      close("actionrow", part);
    } else if (part === "button") {
      const [label, target, emoji, style, disabled] = splitParts(value);
      const button: RenderedButton = {
        type: "button",
        label: label ?? "",
        target: target ?? "",
        style: parseButtonStyle(style),
        ...(emoji ? { emoji } : {}),
        ...(disabled ? { disabled: isInline(disabled) } : {}),
      };
      if (button.style === "link") {
        validateUrl(button.target, "button URL", issues);
      }
      current.push(button);
    } else if (part === "select") {
      const [id, placeholder] = splitParts(value);
      lastSelect = {
        type: "select",
        id: id ?? "",
        options: [],
        ...(placeholder ? { placeholder } : {}),
      };
      current.push(lastSelect);
    } else if (part === "option") {
      if (!lastSelect) {
        issues.push({ part, message: "Start a select before adding options." });
        continue;
      }
      const [label, optionValue, description, emoji] = splitParts(value);
      lastSelect.options.push({
        label: label ?? "",
        value: optionValue ?? "",
        ...(description ? { description } : {}),
        ...(emoji ? { emoji } : {}),
      });
    }
  }
  appendText(source.slice(cursor));

  if (stack.length > 1) {
    issues.push({ part: "components", message: "A container or action row is not closed." });
  }
  return { mode: "components-v2", components: root };

  function appendText(value: string): void {
    const text = restore(value).trim();
    if (text.length > 0) {
      (stack.at(-1)?.values ?? root).push({ type: "text", content: text });
    }
  }

  function close(kind: "container" | "section" | "actionrow", part: string): void {
    if (stack.at(-1)?.kind !== kind) {
      issues.push({ part, message: `There is no open ${kind} to close.` });
      return;
    }
    stack.pop();
  }
}

function splitParts(value: string): string[] {
  return value.split(/\s*(?:&&|\|\||::|\|)\s*/u).map((part) => part.trim());
}

function parseColor(value: string, issues: ScriptValidationIssue[]): number {
  const normalized = value.trim().toLocaleLowerCase();
  const named: Readonly<Record<string, number>> = {
    red: 0xed4245,
    green: 0x57f287,
    blue: 0x5865f2,
    yellow: 0xfee75c,
    black: 0x000000,
    white: 0xffffff,
  };
  if (named[normalized] !== undefined) {
    return named[normalized];
  }
  const hex = normalized.replace(/^#/u, "");
  if (/^[0-9a-f]{6}$/u.test(hex)) {
    return Number.parseInt(hex, 16);
  }
  issues.push({ part: "color", message: `"${value}" is not a supported color.` });
  return 0;
}

function parseButtonStyle(value: string | undefined): RenderedButton["style"] {
  const normalized = value?.toLocaleLowerCase();
  return normalized === "primary" ||
    normalized === "secondary" ||
    normalized === "success" ||
    normalized === "danger"
    ? normalized
    : "link";
}

function isInline(value: string): boolean {
  return ["true", "yes", "on", "inline", "disabled"].includes(value.toLocaleLowerCase());
}

function validateUrl(value: string, part: string, issues: ScriptValidationIssue[]): void {
  if (/^https?:\/\//iu.test(value)) {
    return;
  }
  issues.push({ part, message: "URLs must use http or https." });
}

function validateRenderedMessage(message: RenderedMessage, issues: ScriptValidationIssue[]): void {
  if ((message.content?.length ?? 0) > 2_000) {
    issues.push({ part: "content", message: "Message content may not exceed 2,000 characters." });
  }
  if ((message.embeds?.length ?? 0) > 10) {
    issues.push({ part: "embed", message: "A message may contain at most 10 embeds." });
  }

  let embedTextLength = 0;
  for (const embed of message.embeds ?? []) {
    embedTextLength +=
      (embed.title?.length ?? 0) +
      (embed.description?.length ?? 0) +
      (embed.author?.name.length ?? 0) +
      (embed.footer?.text.length ?? 0) +
      (embed.fields ?? []).reduce(
        (total, field) => total + field.name.length + field.value.length,
        0,
      );
    validateLength(embed.title, 256, "embed title", issues);
    validateLength(embed.description, 4_096, "embed description", issues);
    validateLength(embed.author?.name, 256, "embed author", issues);
    validateLength(embed.footer?.text, 2_048, "embed footer", issues);
    if ((embed.fields?.length ?? 0) > 25) {
      issues.push({ part: "field", message: "An embed may contain at most 25 fields." });
    }
    for (const field of embed.fields ?? []) {
      validateLength(field.name, 256, "field name", issues);
      validateLength(field.value, 1_024, "field value", issues);
    }
  }
  if (embedTextLength > 6_000) {
    issues.push({ part: "embed", message: "Embed text may not exceed 6,000 characters." });
  }

  const components = flattenComponents(message.components ?? []);
  const rows = components.filter((component) => component.type === "action-row");
  if (rows.length > 5) {
    issues.push({ part: "button", message: "A message may contain at most five action rows." });
  }
  for (const row of rows) {
    if (row.components.length > 5) {
      issues.push({ part: "button", message: "An action row may contain at most five buttons." });
    }
  }
  for (const component of components) {
    if (component.type === "select" && component.options.length > 25) {
      issues.push({ part: "select", message: "A select menu may contain at most 25 options." });
    }
  }
  if (message.mode === "components-v2") {
    if (components.length > 40) {
      issues.push({ part: "components", message: "A message may contain at most 40 components." });
    }
    const componentText = components
      .filter(
        (component): component is Extract<RenderedComponent, { type: "text" }> =>
          component.type === "text",
      )
      .reduce((total, component) => total + component.content.length, 0);
    if (componentText > 4_000) {
      issues.push({
        part: "components",
        message: "Component text may not exceed 4,000 characters.",
      });
    }
  }
}

function validateLength(
  value: string | undefined,
  maximum: number,
  part: string,
  issues: ScriptValidationIssue[],
): void {
  if ((value?.length ?? 0) > maximum) {
    issues.push({ part, message: `This part may not exceed ${maximum} characters.` });
  }
}

function flattenComponents(components: readonly RenderedComponent[]): RenderedComponent[] {
  const flattened: RenderedComponent[] = [];
  for (const component of components) {
    flattened.push(component);
    if (component.type === "container" || component.type === "section") {
      flattened.push(...flattenComponents(component.components));
    }
  }
  return flattened;
}

function expandIncludes(source: string, context: ScriptContext, stack: readonly string[]): string {
  if (stack.length > MAX_INCLUDE_DEPTH) {
    throw new Error(`Custom-script includes may not nest more than ${MAX_INCLUDE_DEPTH} levels.`);
  }
  return source.replace(/\{cscript:([^}]+)\}/gu, (token, rawName: string) => {
    const name = rawName.trim();
    const included = context.includes?.[name];
    if (included === undefined) {
      throw new Error(`Custom script "${name}" does not exist.`);
    }
    if (stack.includes(name)) {
      throw new Error(`Custom script "${name}" contains a circular include.`);
    }
    return expandIncludes(included, context, [...stack, name]);
  });
}

function findUnknownParts(source: string, issues: ScriptValidationIssue[]): void {
  const componentsV2 = source.startsWith("{cv2}");
  const known = componentsV2
    ? new Set([
        "cv2",
        "container",
        "/container",
        "section",
        "/section",
        "text",
        "separator",
        "gallery",
        "actionrow",
        "/actionrow",
        "button",
        "select",
        "option",
      ])
    : new Set([
        "embed",
        "content",
        "title",
        "description",
        "colour",
        "color",
        "url",
        "author",
        "footer",
        "thumbnail",
        "image",
        "field",
        "timestamp",
        "button",
        "delete",
      ]);
  for (const match of source.matchAll(/\{([^{}]+)\}/gu)) {
    const body = match[1]?.trim() ?? "";
    const part = body.split(":", 1)[0] ?? "";
    if (known.has(part) || /^[A-Za-z][\w.]*(?::[A-Za-z0-9]+)?$/u.test(body)) {
      continue;
    }
    issues.push({ part, message: "This part is not recognized." });
  }
}

function failure(
  issues: ScriptValidationIssue[],
  message?: RenderedMessage,
): ScriptValidationResult {
  return {
    valid: false,
    issues,
    ...(message ? { message } : {}),
  };
}
