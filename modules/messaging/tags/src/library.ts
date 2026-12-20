import { renderScript, validateScript } from "@openbotia/scripting";

import type { RenderedButton, RenderedComponent, RenderedMessage } from "@openbotia/scripting";

export interface TagRecord {
  readonly id: string;
  readonly name: string;
  readonly script: string;
  readonly ownerId: string;
  readonly aliases: readonly string[];
  readonly restrictedRoleIds: readonly string[];
  readonly useCount: number;
  readonly createdAt: number;
}

export interface MentionPolicy {
  readonly allowEveryone: boolean;
  readonly allowRoles: boolean;
}

export type ContentSafetyResult =
  | Readonly<{ status: "allowed" }>
  | Readonly<{ status: "denied"; reason: string }>
  | Readonly<{ status: "not_configured" }>;

const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}_.-]{0,99}$/u;
const DENIED_TAG_NAMES = new Set([
  "add",
  "edit",
  "remove",
  "alias",
  "list",
  "search",
  "info",
  "raw",
  "transfer",
  "restrict",
]);

export class TagLibrary {
  readonly #records = new Map<string, TagRecord>();
  readonly #aliases = new Map<string, string>();
  readonly #safety: ((script: string, ownerId: string) => ContentSafetyResult) | undefined;
  readonly #maximum: number;
  readonly #deniedNames: Set<string>;
  #sequence = 0;

  constructor(
    options: Readonly<{
      maximum?: number;
      contentSafety?: (script: string, ownerId: string) => ContentSafetyResult;
      reservedNames?: readonly string[];
    }> = {},
  ) {
    this.#maximum = options.maximum ?? 250;
    this.#safety = options.contentSafety;
    this.#deniedNames = new Set(DENIED_TAG_NAMES);
    for (const name of options.reservedNames ?? []) this.#deniedNames.add(normalizeName(name));
  }

  list(ownerId?: string): readonly TagRecord[] {
    return [...this.#records.values()]
      .filter((record) => ownerId === undefined || record.ownerId === ownerId)
      .map((record) => structuredClone(record));
  }

  search(text: string): readonly TagRecord[] {
    const needle = text.toLocaleLowerCase();
    return [...this.#records.values()]
      .filter(
        (record) =>
          record.name.toLocaleLowerCase().includes(needle) ||
          record.aliases.some((alias) => alias.toLocaleLowerCase().includes(needle)),
      )
      .map((record) => structuredClone(record));
  }

  get(name: string): TagRecord | undefined {
    const record = this.#records.get(this.resolveName(name));
    return record ? structuredClone(record) : undefined;
  }

  add(name: string, script: string, ownerId: string, memberMayCreate: boolean): TagRecord {
    this.validateTagName(name);
    validatePublishedScript(script);
    if (this.#records.size >= this.#maximum) throw new Error("The tag limit has been reached.");
    if (memberMayCreate) this.assertSafe(script, ownerId);
    const key = normalizeName(name);
    if (this.#records.has(key) || this.#aliases.has(key))
      throw new Error(`Tag "${name}" already exists.`);
    const record: TagRecord = {
      id: `tag:${this.#sequence++}`,
      name,
      script,
      ownerId,
      aliases: [],
      restrictedRoleIds: [],
      useCount: 0,
      createdAt: Date.now(),
    };
    this.#records.set(key, record);
    return structuredClone(record);
  }

  edit(name: string, script: string, actorId: string, mayManage: boolean): TagRecord {
    const record = this.require(name);
    this.requireOwner(record, actorId, mayManage);
    validatePublishedScript(script);
    if (record.ownerId === actorId) this.assertSafe(script, actorId);
    const updated = { ...record, script };
    this.#records.set(normalizeName(record.name), updated);
    return structuredClone(updated);
  }

  remove(name: string, actorId: string, mayManage: boolean): boolean {
    const record = this.require(name);
    this.requireOwner(record, actorId, mayManage);
    for (const alias of record.aliases) this.#aliases.delete(normalizeName(alias));
    return this.#records.delete(normalizeName(record.name));
  }

  alias(name: string, alias: string, actorId: string, mayManage: boolean): TagRecord {
    const record = this.require(name);
    this.requireOwner(record, actorId, mayManage);
    this.validateTagName(alias);
    const aliasKey = normalizeName(alias);
    if (this.#records.has(aliasKey) || this.#aliases.has(aliasKey)) {
      throw new Error(`Tag alias "${alias}" already exists.`);
    }
    const updated = { ...record, aliases: [...record.aliases, alias] };
    this.#aliases.set(aliasKey, normalizeName(record.name));
    this.#records.set(normalizeName(record.name), updated);
    return structuredClone(updated);
  }

  transfer(name: string, fromId: string, toId: string): TagRecord {
    const record = this.require(name);
    if (record.ownerId !== fromId) throw new Error("Only the tag owner may transfer it.");
    if (!toId) throw new Error("A transfer recipient is required.");
    const updated = { ...record, ownerId: toId };
    this.#records.set(normalizeName(record.name), updated);
    return structuredClone(updated);
  }

  restrict(name: string, roleId: string, actorId: string, mayManage: boolean): TagRecord {
    const record = this.require(name);
    this.requireOwner(record, actorId, mayManage);
    const updated = {
      ...record,
      restrictedRoleIds:
        roleId === "off" ? [] : [...new Set([...record.restrictedRoleIds, roleId])],
    };
    this.#records.set(normalizeName(record.name), updated);
    return structuredClone(updated);
  }

  use(
    input: Readonly<{
      name: string;
      actorId: string;
      roleIds: readonly string[];
      args: string;
      mentionPolicy?: MentionPolicy;
      variables?: Readonly<Record<string, unknown>>;
    }>,
  ): Readonly<{ record: TagRecord; message: RenderedMessage }> {
    const record = this.require(input.name);
    if (
      record.restrictedRoleIds.length > 0 &&
      !record.restrictedRoleIds.some((role) => input.roleIds.includes(role))
    ) {
      throw new Error("You do not have a role allowed to use this tag.");
    }
    const incremented = { ...record, useCount: record.useCount + 1 };
    this.#records.set(normalizeName(record.name), incremented);
    const message = renderScript(record.script, {
      variables: {
        ...input.variables,
        user: input.variables?.["user"] ?? input.actorId,
        args: input.args,
      },
    });
    return {
      record: structuredClone(incremented),
      message: enforceMentionPolicy(message, input.mentionPolicy ?? safeMentions()),
    };
  }

  private validateTagName(name: string): void {
    validateLibraryName(name, "Tag");
    if (this.#deniedNames.has(normalizeName(name))) {
      throw new Error(`Tag name "${name}" collides with a tag command.`);
    }
  }

  private require(name: string): TagRecord {
    const record = this.#records.get(this.resolveName(name));
    if (!record) throw new Error(`Tag "${name}" does not exist.`);
    return record;
  }

  private resolveName(name: string): string {
    const key = normalizeName(name);
    return this.#aliases.get(key) ?? key;
  }

  private requireOwner(record: TagRecord, actorId: string, mayManage: boolean): void {
    if (record.ownerId !== actorId && !mayManage) {
      throw new Error("Only the tag owner or a message manager may change this tag.");
    }
  }

  private assertSafe(script: string, ownerId: string): void {
    if (!this.#safety) {
      throw new Error(
        "Member tag creation is unavailable: automod content validation is not configured.",
      );
    }
    const result = this.#safety(script, ownerId);
    if (result.status === "not_configured") {
      throw new Error(
        "Member tag creation is unavailable: automod content validation is not configured.",
      );
    }
    if (result.status === "denied") throw new Error(`Tag rejected by automod: ${result.reason}`);
  }
}

export function validatePublishedScript(script: string): RenderedMessage {
  const validation = validateScript(script);
  if (!validation.valid || !validation.message) {
    throw new Error(validation.issues.map((issue) => `${issue.part}: ${issue.message}`).join("; "));
  }
  assertOnlyLinkButtons(validation.message);
  return validation.message;
}

export function enforceMentionPolicy(
  message: RenderedMessage,
  policy: MentionPolicy,
): RenderedMessage {
  const sanitize = (value: string) => {
    const withoutMass = policy.allowEveryone
      ? value
      : value.replace(/@(everyone|here)/giu, "@\u200B$1");
    return policy.allowRoles ? withoutMass : withoutMass.replace(/<@&(\d+)>/gu, "<@\u200B&$1>");
  };
  return {
    ...structuredClone(message),
    ...(message.content !== undefined ? { content: sanitize(message.content) } : {}),
    ...(message.embeds !== undefined
      ? {
          embeds: message.embeds.map((embed) => ({
            ...structuredClone(embed),
            ...(embed.title !== undefined ? { title: sanitize(embed.title) } : {}),
            ...(embed.description !== undefined
              ? { description: sanitize(embed.description) }
              : {}),
            ...(embed.author !== undefined
              ? { author: { ...embed.author, name: sanitize(embed.author.name) } }
              : {}),
            ...(embed.footer !== undefined
              ? { footer: { ...embed.footer, text: sanitize(embed.footer.text) } }
              : {}),
            ...(embed.fields !== undefined
              ? {
                  fields: embed.fields.map((field) => ({
                    ...field,
                    name: sanitize(field.name),
                    value: sanitize(field.value),
                  })),
                }
              : {}),
          })),
        }
      : {}),
    ...(message.components !== undefined
      ? {
          components: message.components.map((component) => sanitizeComponent(component, sanitize)),
        }
      : {}),
  };
}

function sanitizeComponent(
  component: RenderedComponent,
  sanitize: (value: string) => string,
): RenderedComponent {
  if (component.type === "text") return { ...component, content: sanitize(component.content) };
  if (component.type === "button") return { ...component, label: sanitize(component.label) };
  if (component.type === "separator") return { ...component };
  if (component.type === "gallery") return structuredClone(component);
  if (component.type === "action-row") {
    return {
      ...component,
      components: component.components.map((child) =>
        child.type === "button"
          ? { ...child, label: sanitize(child.label) }
          : {
              ...child,
              ...(child.placeholder !== undefined
                ? { placeholder: sanitize(child.placeholder) }
                : {}),
              options: child.options.map((option) => ({
                ...option,
                label: sanitize(option.label),
                ...(option.description !== undefined
                  ? { description: sanitize(option.description) }
                  : {}),
              })),
            },
      ),
    };
  }
  if (component.type === "select") {
    return {
      ...component,
      ...(component.placeholder !== undefined
        ? { placeholder: sanitize(component.placeholder) }
        : {}),
      options: component.options.map((option) => ({
        ...option,
        label: sanitize(option.label),
        ...(option.description !== undefined ? { description: sanitize(option.description) } : {}),
      })),
    };
  }
  if (component.type === "section") {
    return {
      ...component,
      components: component.components.map((child) => {
        if (child.type === "text") return { ...child, content: sanitize(child.content) };
        if (child.type === "button") return { ...child, label: sanitize(child.label) };
        return structuredClone(child);
      }),
    };
  }
  return {
    ...component,
    components: component.components.map((child) => sanitizeComponent(child, sanitize)),
  };
}

function assertOnlyLinkButtons(message: RenderedMessage): void {
  for (const component of message.components ?? []) {
    if (
      containsOwnedComponent(component) ||
      flattenButtons(component).some((button) => button.style !== "link")
    ) {
      throw new Error(
        "Interactive custom-id buttons require an owning feature; embed publishing accepts link buttons only.",
      );
    }
  }
}

function flattenButtons(component: RenderedComponent): RenderedButton[] {
  if (component.type === "button") return [component];
  if (component.type === "action-row") {
    return component.components.filter((child): child is RenderedButton => child.type === "button");
  }
  if (component.type === "container") return component.components.flatMap(flattenButtons);
  if (component.type === "section") return component.components.flatMap(flattenButtons);
  return [];
}

function containsOwnedComponent(component: RenderedComponent): boolean {
  if (component.type === "select") return true;
  if (component.type === "action-row")
    return component.components.some((child) => child.type === "select");
  if (component.type === "container") return component.components.some(containsOwnedComponent);
  if (component.type === "section") {
    return component.components.some(
      (child) => child.type !== "gallery" && containsOwnedComponent(child),
    );
  }
  return false;
}

function validateLibraryName(name: string, kind: string): void {
  if (!NAME_PATTERN.test(name)) {
    throw new Error(
      `${kind} names must start with a letter or digit and use at most 100 letters, digits, dots, underscores, or hyphens.`,
    );
  }
}

function normalizeName(name: string): string {
  return name.trim().toLocaleLowerCase();
}

function safeMentions(): MentionPolicy {
  return { allowEveryone: false, allowRoles: false };
}
