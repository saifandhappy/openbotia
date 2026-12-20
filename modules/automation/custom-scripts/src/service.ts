import { renderScript, validateScript } from "@openbotia/scripting";
import type { RenderedMessage, ScriptContext } from "@openbotia/scripting";

const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/u;
const INCLUDE_PATTERN = /\{cscript:([a-z0-9][a-z0-9_-]{0,31})\}/giu;
const MAX_SOURCE_LENGTH = 12_000;

export interface CustomScriptTarget {
  botId: string;
  guildId: string;
}

export interface CustomScriptUsage {
  ownerType: string;
  ownerId: string;
}

export interface CustomScript {
  botId: string;
  guildId: string;
  name: string;
  source: string;
  creatorId: string;
  editorId: string;
  revision: number;
  allowPrivilegedMentions: boolean;
  updatedAt: Date;
}

export interface CustomScriptStore {
  get(target: CustomScriptTarget, name: string): Promise<CustomScript | undefined>;
  list(target: CustomScriptTarget): Promise<readonly CustomScript[]>;
  save(script: CustomScript): Promise<void>;
  remove(target: CustomScriptTarget, name: string): Promise<boolean>;
  usages(target: CustomScriptTarget, name: string): Promise<readonly CustomScriptUsage[]>;
  addUsage(target: CustomScriptTarget, name: string, usage: CustomScriptUsage): Promise<void>;
  removeUsage(
    target: CustomScriptTarget,
    name: string,
    ownerType: string,
    ownerId: string,
  ): Promise<boolean>;
}

export interface CustomScriptLimitAdapter {
  maximum(target: CustomScriptTarget): Promise<number>;
}

export interface CustomScriptPolicyAdapter {
  canUsePrivilegedMentions(target: CustomScriptTarget, actorId: string): Promise<boolean>;
}

export class MemoryCustomScriptStore implements CustomScriptStore {
  private readonly scripts = new Map<string, CustomScript>();
  private readonly references = new Map<string, Map<string, CustomScriptUsage>>();

  async get(target: CustomScriptTarget, name: string): Promise<CustomScript | undefined> {
    const script = this.scripts.get(scriptKey(target, name));
    return script ? clone(script) : undefined;
  }

  async list(target: CustomScriptTarget): Promise<readonly CustomScript[]> {
    const prefix = `${target.botId}:${target.guildId}:`;
    return [...this.scripts.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, script]) => clone(script))
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  async save(script: CustomScript): Promise<void> {
    this.scripts.set(scriptKey(script, script.name), clone(script));
  }

  async remove(target: CustomScriptTarget, name: string): Promise<boolean> {
    const removed = this.scripts.delete(scriptKey(target, name));
    this.references.delete(scriptKey(target, name));
    return removed;
  }

  async usages(target: CustomScriptTarget, name: string): Promise<readonly CustomScriptUsage[]> {
    return [...(this.references.get(scriptKey(target, name))?.values() ?? [])].map((usage) => ({
      ...usage,
    }));
  }

  async addUsage(
    target: CustomScriptTarget,
    name: string,
    usage: CustomScriptUsage,
  ): Promise<void> {
    const key = scriptKey(target, name);
    const entries = this.references.get(key) ?? new Map<string, CustomScriptUsage>();
    entries.set(`${usage.ownerType}:${usage.ownerId}`, { ...usage });
    this.references.set(key, entries);
  }

  async removeUsage(
    target: CustomScriptTarget,
    name: string,
    ownerType: string,
    ownerId: string,
  ): Promise<boolean> {
    return this.references.get(scriptKey(target, name))?.delete(`${ownerType}:${ownerId}`) ?? false;
  }
}

export class CustomScriptService {
  private readonly store: CustomScriptStore;
  private readonly limits: CustomScriptLimitAdapter;
  private readonly policy: CustomScriptPolicyAdapter;
  private readonly includeDepth: number;

  constructor(
    store: CustomScriptStore,
    limits: CustomScriptLimitAdapter,
    policy: CustomScriptPolicyAdapter,
    includeDepth = 8,
  ) {
    this.store = store;
    this.limits = limits;
    this.policy = policy;
    this.includeDepth = includeDepth;
  }

  async save(
    target: CustomScriptTarget,
    actorId: string,
    nameInput: string,
    sourceInput: string,
  ): Promise<CustomScript> {
    const name = normalizeName(nameInput);
    if (nameInput !== name) {
      throw new Error("Script names are case-sensitive and must already be lowercase.");
    }
    const source = sourceInput.trim();
    if (source.length === 0 || source.length > MAX_SOURCE_LENGTH) {
      throw new Error(`A custom script must contain 1 to ${MAX_SOURCE_LENGTH} characters.`);
    }
    const existing = await this.store.get(target, name);
    if (
      !existing &&
      (await this.store.list(target)).length >= (await this.limits.maximum(target))
    ) {
      throw new Error("This server reached its custom-script limit.");
    }

    const all = await this.store.list(target);
    const prospective = all.filter((script) => script.name !== name);
    const candidate: CustomScript = {
      ...target,
      name,
      source,
      creatorId: existing?.creatorId ?? actorId,
      editorId: actorId,
      revision: (existing?.revision ?? 0) + 1,
      allowPrivilegedMentions: await this.policy.canUsePrivilegedMentions(target, actorId),
      updatedAt: new Date(),
    };
    prospective.push(candidate);
    const index = new Map(prospective.map((script) => [script.name, script]));
    this.assertNoCycle(name, index);
    const expanded = this.expandSaved(name, index, new Set(), 0);
    const issues = validateSavedSource(expanded);
    if (issues.length > 0) {
      throw new Error(issues.map((issue) => `${issue.part}: ${issue.message}`).join("; "));
    }
    await this.store.save(candidate);
    return clone(candidate);
  }

  async remove(target: CustomScriptTarget, nameInput: string, confirm = false): Promise<boolean> {
    const name = normalizeName(nameInput);
    await this.require(target, name);
    const usages = await this.store.usages(target, name);
    if (usages.length > 0 && !confirm) {
      throw new Error(
        `This script is used by ${usages.length} item${usages.length === 1 ? "" : "s"}. Confirm removal first.`,
      );
    }
    return this.store.remove(target, name);
  }

  async list(target: CustomScriptTarget): Promise<readonly CustomScript[]> {
    return this.store.list(target);
  }

  async view(target: CustomScriptTarget, name: string): Promise<CustomScript> {
    return clone(await this.require(target, name));
  }

  async usage(target: CustomScriptTarget, name: string): Promise<readonly CustomScriptUsage[]> {
    await this.require(target, name);
    return this.store.usages(target, name);
  }

  async expandIncludes(target: CustomScriptTarget, source: string): Promise<string> {
    const index = new Map((await this.store.list(target)).map((script) => [script.name, script]));
    return expandSource(source, index, new Set(), 0, this.includeDepth);
  }

  async render(
    target: CustomScriptTarget,
    name: string,
    context: ScriptContext = {},
  ): Promise<RenderedMessage> {
    const script = await this.require(target, name);
    const expanded = await this.expandIncludes(target, script.source);
    return renderScript(expanded, context);
  }

  async registerUsage(
    target: CustomScriptTarget,
    source: string,
    ownerType: string,
    ownerId: string,
  ): Promise<readonly string[]> {
    const names = includedNames(source);
    const existing = await this.store.list(target);
    const known = new Set(existing.map((script) => script.name));
    for (const name of names) {
      if (known.has(name)) {
        await this.store.addUsage(target, name, { ownerType, ownerId });
      }
    }
    return [...new Set(names)];
  }

  private async require(target: CustomScriptTarget, nameInput: string): Promise<CustomScript> {
    const name = normalizeName(nameInput);
    const script = await this.store.get(target, name);
    if (!script) {
      throw new Error(`Custom script "${name}" does not exist.`);
    }
    return script;
  }

  private assertNoCycle(name: string, index: ReadonlyMap<string, CustomScript>): void {
    this.expandSaved(name, index, new Set(), 0);
  }

  private expandSaved(
    name: string,
    index: ReadonlyMap<string, CustomScript>,
    stack: Set<string>,
    depth: number,
  ): string {
    const script = index.get(name);
    if (!script) {
      return `{cscript:${name}}`;
    }
    if (stack.has(name)) {
      throw new Error(`Custom script cycle detected at "${name}".`);
    }
    if (depth >= this.includeDepth) {
      throw new Error(`Custom script nesting exceeds the ${this.includeDepth}-level limit.`);
    }
    stack.add(name);
    const expanded = expandSource(script.source, index, stack, depth, this.includeDepth);
    stack.delete(name);
    return expanded;
  }
}

export function includedNames(source: string): readonly string[] {
  return [...source.matchAll(INCLUDE_PATTERN)].map((match) => match[1] ?? "").filter(Boolean);
}

function validateSavedSource(source: string) {
  const direct = validateScript(source);
  if (direct.valid) {
    return [];
  }
  if (
    direct.issues.every((issue) => issue.message.startsWith("Start an embed with")) &&
    /\{(?:title|description|colour|color|url|author|footer|thumbnail|image|field|timestamp)(?::[^{}]*)?\}/iu.test(
      source,
    )
  ) {
    return validateScript(`{embed}${source}`).issues;
  }
  return direct.issues;
}

function expandSource(
  source: string,
  index: ReadonlyMap<string, CustomScript>,
  stack: Set<string>,
  depth: number,
  maximumDepth: number,
): string {
  if (depth >= maximumDepth) {
    throw new Error(`Custom script nesting exceeds the ${maximumDepth}-level limit.`);
  }
  return source.replace(INCLUDE_PATTERN, (_match, rawName: string) => {
    const script = index.get(rawName);
    if (!script) {
      return `{cscript:${rawName}}`;
    }
    if (stack.has(rawName)) {
      throw new Error(`Custom script cycle detected at "${rawName}".`);
    }
    const next = new Set(stack);
    next.add(rawName);
    return expandSource(script.source, index, next, depth + 1, maximumDepth);
  });
}

function normalizeName(input: string): string {
  const normalized = input.trim();
  if (!NAME_PATTERN.test(normalized)) {
    throw new Error(
      "A script name must start with a letter or number, use lowercase letters, numbers, hyphens or underscores, and be at most 32 characters.",
    );
  }
  return normalized;
}

function scriptKey(target: CustomScriptTarget, name: string): string {
  return `${target.botId}:${target.guildId}:${name}`;
}

function clone(script: CustomScript): CustomScript {
  return { ...script, updatedAt: new Date(script.updatedAt) };
}
