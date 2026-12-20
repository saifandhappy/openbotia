export type AutomodFilter =
  | "invites"
  | "links"
  | "spam"
  | "duplicates"
  | "caps"
  | "emojis"
  | "mentions"
  | "spoilers"
  | "newlines"
  | "attachments"
  | "words"
  | "regex"
  | "zalgo"
  | "scam";

export type AutomodAction = "delete" | "warn" | "timeout" | "jail" | "kick" | "ban";

export interface ActionStep {
  at: number;
  action: AutomodAction;
  durationMs?: number;
}

export interface FilterRule {
  enabled: boolean;
  threshold?: number;
  actions: readonly ActionStep[];
}

export interface AutomodExemption {
  kind: "member" | "role" | "channel";
  id: string;
  filter?: AutomodFilter;
  reason?: string;
}

export interface AutomodConfiguration {
  botId: string;
  guildId: string;
  filters: Partial<Record<AutomodFilter, FilterRule>>;
  blockedWords: readonly string[];
  wordMode: "contains" | "whole" | "smart";
  patterns: readonly { name: string; source: string }[];
  allowedDomains: readonly string[];
  allowedInviteGuildIds: readonly string[];
  exemptions: readonly AutomodExemption[];
  exemptStaff: boolean;
  noticeEnabled: boolean;
  violationWindowMs: number;
}

export interface AutomodMessage {
  id: string;
  guildId: string;
  channelId: string;
  authorId: string;
  content: string;
  attachmentCount: number;
  mentionCount: number;
  isBot: boolean;
  isWebhook: boolean;
  memberRoleIds: readonly string[];
  isAdministrator: boolean;
  hasManageMessages: boolean;
  recentMessages?: readonly { content: string; createdAt: Date }[];
  createdAt: Date;
}

export interface AutomodMatch {
  filter: AutomodFilter;
  detail: string;
}

export interface AutomodDecision {
  action: AutomodAction | "none";
  filter?: AutomodFilter;
  detail?: string;
  violationCount: number;
  durationMs?: number;
  paused: boolean;
}

export interface AutomodViolation {
  id: string;
  botId: string;
  guildId: string;
  memberId: string;
  filter: AutomodFilter;
  excerpt: string;
  action: AutomodAction;
  createdAt: Date;
}

export interface AutomodRepository {
  getConfiguration(botId: string, guildId: string): Promise<AutomodConfiguration | undefined>;
  saveConfiguration(configuration: AutomodConfiguration): Promise<void>;
  recordViolation(
    input: Omit<AutomodViolation, "id" | "createdAt">,
    windowStart: Date,
  ): Promise<{ violation: AutomodViolation; count: number }>;
  updateViolationAction(violationId: string, action: AutomodAction): Promise<void>;
}

export interface AutomodGateway {
  deleteMessage(message: AutomodMessage, reason: string): Promise<void>;
  applyAction(
    message: AutomodMessage,
    action: Exclude<AutomodAction, "delete">,
    durationMs: number | undefined,
    reason: string,
  ): Promise<void>;
  sendNotice?(message: AutomodMessage, content: string): Promise<void>;
}

export const AUTOMOD_FILTERS: readonly AutomodFilter[] = [
  "invites",
  "links",
  "spam",
  "duplicates",
  "caps",
  "emojis",
  "mentions",
  "spoilers",
  "newlines",
  "attachments",
  "words",
  "regex",
  "zalgo",
  "scam",
];

export function validateRegexPattern(name: string, source: string): RegExp {
  const normalizedName = name.trim();
  if (!/^[a-z0-9_-]{1,32}$/iu.test(normalizedName)) {
    throw new Error("Regex names must be 1-32 letters, numbers, dashes or underscores.");
  }
  if (source.length === 0 || source.length > 256) {
    throw new Error("Regex patterns must contain 1-256 characters.");
  }
  const rejected = [
    [/\(\?<?[=!]/u, "lookarounds"],
    [/\\[1-9]/u, "backreferences"],
    [/\([^)]*[+*][^)]*\)[+*{]/u, "nested quantifiers"],
    [/\([^)]*\|[^)]*\)[+*{]/u, "alternation inside a quantified group"],
    [/\.[*+]\s*.*\.[*+]/u, "ambiguous repeated wildcards"],
  ] as const;
  for (const [pattern, label] of rejected) {
    if (pattern.test(source)) {
      throw new Error(`Regex pattern rejected because ${label} are not allowed.`);
    }
  }
  const quantifierCount =
    source.replace(/\\./gu, "").match(/(?<!\\)(?:[+*?]|\{\d+(?:,\d*)?\})/gu)?.length ?? 0;
  if (quantifierCount > 1) {
    throw new Error(
      "Regex pattern rejected because multiple quantified atoms can cause excessive backtracking.",
    );
  }
  try {
    return new RegExp(source, "iu");
  } catch (error) {
    throw new Error(
      `Invalid regex pattern: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

export function normalizeDomain(raw: string): string | undefined {
  try {
    const url = new URL(/^https?:\/\//iu.test(raw) ? raw : `https://${raw}`);
    if (url.username || url.password) return undefined;
    return url.hostname.replace(/^\*\./u, "").replace(/\.+$/u, "").toLocaleLowerCase();
  } catch {
    return undefined;
  }
}

export function domainAllowed(hostname: string, allowed: readonly string[]): boolean {
  const normalized = normalizeDomain(hostname);
  if (!normalized) return false;
  return allowed.some((candidate) => {
    const domain = normalizeDomain(candidate);
    return domain !== undefined && (normalized === domain || normalized.endsWith(`.${domain}`));
  });
}

export function defaultAutomodConfiguration(botId: string, guildId: string): AutomodConfiguration {
  const filters = Object.fromEntries(
    AUTOMOD_FILTERS.map((filter) => [
      filter,
      {
        enabled: false,
        ...(THRESHOLDS[filter] !== undefined ? { threshold: THRESHOLDS[filter] } : {}),
        actions: [{ at: 1, action: "delete" }],
      },
    ]),
  ) as Partial<Record<AutomodFilter, FilterRule>>;
  return {
    botId,
    guildId,
    filters,
    blockedWords: [],
    wordMode: "smart",
    patterns: [],
    allowedDomains: [],
    allowedInviteGuildIds: [],
    exemptions: [],
    exemptStaff: true,
    noticeEnabled: true,
    violationWindowMs: 60 * 60 * 1_000,
  };
}

const THRESHOLDS: Partial<Record<AutomodFilter, number>> = {
  spam: 5,
  duplicates: 3,
  caps: 70,
  emojis: 8,
  mentions: 5,
  spoilers: 5,
  newlines: 10,
  attachments: 5,
};

export function isExempt(
  message: AutomodMessage,
  config: AutomodConfiguration,
  filter: AutomodFilter,
): boolean {
  if (message.isBot || message.isWebhook || message.isAdministrator) return true;
  if (config.exemptStaff && message.hasManageMessages) return true;
  return config.exemptions.some(
    (entry) =>
      (entry.filter === undefined || entry.filter === filter) &&
      ((entry.kind === "member" && entry.id === message.authorId) ||
        (entry.kind === "channel" && entry.id === message.channelId) ||
        (entry.kind === "role" && message.memberRoleIds.includes(entry.id))),
  );
}

export function matchAutomod(
  message: AutomodMessage,
  config: AutomodConfiguration,
): readonly AutomodMatch[] {
  const matches: AutomodMatch[] = [];
  for (const filter of AUTOMOD_FILTERS) {
    const rule = config.filters[filter];
    if (!rule?.enabled || isExempt(message, config, filter)) continue;
    const threshold = rule.threshold ?? THRESHOLDS[filter] ?? 1;
    if (threshold < 1 || threshold > 127) {
      throw new Error(`Filter "${filter}" threshold must be between 1 and 127.`);
    }
    if (filter === "invites") {
      const ids = [
        ...message.content.matchAll(/discord(?:app)?\.com\/invite\/([a-z0-9-]+)/giu),
      ].map((match) => match[1]);
      if (ids.length > 0) {
        matches.push({ filter, detail: "Contains a Discord invite." });
      }
    } else if (filter === "links") {
      const links = [...message.content.matchAll(/https?:\/\/([^\s/]+)/giu)].map(
        (match) => match[1],
      );
      if (links.some((host) => host && !domainAllowed(host, config.allowedDomains))) {
        matches.push({ filter, detail: "Contains a link outside the allow list." });
      }
    } else if (filter === "spam") {
      const now = message.createdAt.getTime();
      const recent = (message.recentMessages ?? []).filter(
        (entry) => now - entry.createdAt.getTime() <= 5_000,
      );
      if (recent.length + 1 >= threshold) matches.push({ filter, detail: "Rapid message burst." });
    } else if (filter === "duplicates") {
      const duplicates = (message.recentMessages ?? []).filter(
        (entry) => normalizeText(entry.content) === normalizeText(message.content),
      ).length;
      if (duplicates + 1 >= threshold) matches.push({ filter, detail: "Repeated message." });
    } else if (filter === "caps") {
      const letters = [...message.content].filter((character) => /\p{L}/u.test(character));
      const uppercase = letters.filter((character) => character === character.toLocaleUpperCase());
      if (letters.length >= 10 && (uppercase.length / letters.length) * 100 >= threshold) {
        matches.push({ filter, detail: "Excessive capital letters." });
      }
    } else if (filter === "emojis") {
      const count = (message.content.match(/\p{Extended_Pictographic}|\uFE0F/gu) ?? []).length;
      if (count >= threshold) matches.push({ filter, detail: `${count} emojis.` });
    } else if (filter === "mentions" && message.mentionCount >= threshold) {
      matches.push({ filter, detail: `${message.mentionCount} mentions.` });
    } else if (filter === "spoilers") {
      const count = (message.content.match(/\|\|/gu) ?? []).length / 2;
      if (count >= threshold) matches.push({ filter, detail: `${count} spoiler spans.` });
    } else if (filter === "newlines") {
      const count = (message.content.match(/\n/gu) ?? []).length + 1;
      if (count >= threshold) matches.push({ filter, detail: `${count} lines.` });
    } else if (filter === "attachments" && message.attachmentCount >= threshold) {
      matches.push({ filter, detail: `${message.attachmentCount} attachments.` });
    } else if (filter === "words") {
      const word = config.blockedWords.find((candidate) =>
        blockedWordMatches(message.content, candidate, config.wordMode),
      );
      if (word) matches.push({ filter, detail: `Blocked word: ${word}` });
    } else if (filter === "regex") {
      const pattern = config.patterns.find((candidate) =>
        validateRegexPattern(candidate.name, candidate.source).test(message.content),
      );
      if (pattern) matches.push({ filter, detail: `Matched pattern: ${pattern.name}` });
    } else if (filter === "zalgo" && /[\p{M}]{3,}/u.test(message.content.normalize("NFC"))) {
      matches.push({ filter, detail: "Stacked combining characters." });
    } else if (filter === "scam") {
      const normalized = normalizeText(message.content);
      if (
        /(free nitro|discord.*nitro|claim.*gift|steamcommunity\.com.*airdrop)/u.test(normalized)
      ) {
        matches.push({ filter, detail: "Known scam phrase or link shape." });
      }
    }
  }
  return matches;
}

export function blockedWordMatches(
  content: string,
  word: string,
  mode: AutomodConfiguration["wordMode"],
): boolean {
  const normalizedContent = normalizeText(content);
  const normalizedWord = normalizeText(word);
  if (!normalizedWord) return false;
  if (mode === "contains") return normalizedContent.includes(normalizedWord);
  if (mode === "whole") {
    const escaped = normalizedWord.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    return new RegExp(`(?:^|\\s|\\W)${escaped}(?:$|\\s|\\W)`, "iu").test(normalizedContent);
  }
  const smartContent = normalizedContent
    .replace(/[0]/gu, "o")
    .replace(/[1!|]/gu, "i")
    .replace(/[3]/gu, "e")
    .replace(/[4@]/gu, "a")
    .replace(/[5$]/gu, "s")
    .replace(/[7]/gu, "t")
    .replace(/[^a-z0-9]/giu, "");
  return smartContent.includes(normalizedWord.replace(/[^a-z0-9]/giu, ""));
}

export class RunawayGuard {
  private readonly channelWindows = new Map<
    string,
    { startedAt: number; evaluated: number; deleted: number; pausedUntil: number }
  >();
  private readonly windowMs: number;
  private readonly minimumEvaluated: number;
  private readonly maximumShare: number;

  constructor(windowMs = 60_000, minimumEvaluated = 20, maximumShare = 0.6) {
    this.windowMs = windowMs;
    this.minimumEvaluated = minimumEvaluated;
    this.maximumShare = maximumShare;
  }

  record(channelId: string, deleted: boolean, now: Date): { pause: boolean; share: number } {
    let state = this.channelWindows.get(channelId);
    if (!state || now.getTime() - state.startedAt >= this.windowMs) {
      state = { startedAt: now.getTime(), evaluated: 0, deleted: 0, pausedUntil: 0 };
      this.channelWindows.set(channelId, state);
    }
    state.evaluated += 1;
    if (deleted) state.deleted += 1;
    const share = state.evaluated === 0 ? 0 : state.deleted / state.evaluated;
    const triggered =
      state.evaluated >= this.minimumEvaluated &&
      share > this.maximumShare &&
      state.pausedUntil <= now.getTime();
    if (triggered) state.pausedUntil = now.getTime() + this.windowMs * 5;
    return { pause: state.pausedUntil > now.getTime(), share };
  }

  isPaused(channelId: string, now: Date): boolean {
    const state = this.channelWindows.get(channelId);
    return Boolean(state && state.pausedUntil > now.getTime());
  }
}

export class AutomodService {
  private readonly runaway = new RunawayGuard();
  private readonly repository: AutomodRepository;
  private readonly gateway: AutomodGateway;
  private readonly now: () => Date;

  constructor(
    repository: AutomodRepository,
    gateway: AutomodGateway,
    now: () => Date = () => new Date(),
  ) {
    this.repository = repository;
    this.gateway = gateway;
    this.now = now;
  }

  async configuration(botId: string, guildId: string): Promise<AutomodConfiguration> {
    return (
      (await this.repository.getConfiguration(botId, guildId)) ??
      defaultAutomodConfiguration(botId, guildId)
    );
  }

  async save(configuration: AutomodConfiguration): Promise<void> {
    for (const pattern of configuration.patterns) {
      validateRegexPattern(pattern.name, pattern.source);
    }
    for (const [filter, rule] of Object.entries(configuration.filters)) {
      if (!rule) continue;
      if (
        rule.threshold !== undefined &&
        (!Number.isSafeInteger(rule.threshold) || rule.threshold < 1 || rule.threshold > 127)
      ) {
        throw new Error(`Filter "${filter}" threshold must be between 1 and 127.`);
      }
      if (rule.actions.length === 0) {
        throw new Error(`Filter "${filter}" must keep at least one action.`);
      }
      const thresholds = new Set<number>();
      for (const step of rule.actions) {
        if (!Number.isSafeInteger(step.at) || step.at < 1) {
          throw new Error(`Filter "${filter}" action thresholds must be positive integers.`);
        }
        if (thresholds.has(step.at)) {
          throw new Error(`Filter "${filter}" has duplicate action threshold ${step.at}.`);
        }
        thresholds.add(step.at);
        if (
          step.action === "timeout" &&
          (step.durationMs === undefined ||
            step.durationMs < 20_000 ||
            step.durationMs > 28 * 24 * 60 * 60 * 1_000)
        ) {
          throw new Error(
            `Filter "${filter}" timeout actions must last between 20 seconds and 28 days.`,
          );
        }
      }
    }
    await this.repository.saveConfiguration(configuration);
  }

  async test(
    message: AutomodMessage,
    botId: string,
    config?: AutomodConfiguration,
  ): Promise<readonly AutomodMatch[]> {
    return matchAutomod(message, config ?? (await this.configuration(botId, message.guildId)));
  }

  async process(message: AutomodMessage, botId: string): Promise<AutomodDecision> {
    const config = await this.configuration(botId, message.guildId);
    if (this.runaway.isPaused(message.channelId, this.now())) {
      return { action: "none", violationCount: 0, paused: true };
    }
    const matches = matchAutomod(message, config);
    if (matches.length === 0) {
      this.runaway.record(message.channelId, false, this.now());
      return { action: "none", violationCount: 0, paused: false };
    }
    const match = matches[0];
    if (!match) return { action: "none", violationCount: 0, paused: false };
    const rule = config.filters[match.filter];
    const actionStep = rule?.actions[0] ?? { at: 1, action: "delete" as const };
    const excerpt = message.content.slice(0, 240);
    const recorded = await this.repository.recordViolation(
      {
        botId,
        guildId: message.guildId,
        memberId: message.authorId,
        filter: match.filter,
        excerpt,
        action: actionStep.action,
      },
      new Date(this.now().getTime() - config.violationWindowMs),
    );
    const selected =
      [...(rule?.actions ?? [])]
        .filter((step) => step.at <= recorded.count)
        .sort((left, right) => right.at - left.at)[0] ?? actionStep;
    if (recorded.violation.action !== selected.action) {
      await this.repository.updateViolationAction(recorded.violation.id, selected.action);
    }
    if (selected.action === "delete") {
      await this.gateway.deleteMessage(message, `${match.filter}: ${match.detail}`);
    } else {
      await this.gateway.applyAction(
        message,
        selected.action,
        selected.durationMs,
        `${match.filter}: ${match.detail}`,
      );
      await this.gateway.deleteMessage(message, `${match.filter}: ${match.detail}`);
    }
    if (config.noticeEnabled && this.gateway.sendNotice) {
      await this.gateway.sendNotice(
        message,
        `Your message was removed by the ${match.filter} filter.`,
      );
    }
    const guard = this.runaway.record(message.channelId, true, this.now());
    return {
      action: selected.action,
      filter: match.filter,
      detail: match.detail,
      violationCount: recorded.count,
      ...(selected.durationMs !== undefined ? { durationMs: selected.durationMs } : {}),
      paused: guard.pause,
    };
  }
}

function normalizeText(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").trim().toLocaleLowerCase();
}

export class MemoryAutomodRepository implements AutomodRepository {
  private readonly configurations = new Map<string, AutomodConfiguration>();
  private readonly violations: AutomodViolation[] = [];

  async getConfiguration(
    botId: string,
    guildId: string,
  ): Promise<AutomodConfiguration | undefined> {
    const value = this.configurations.get(`${botId}:${guildId}`);
    return value ? structuredClone(value) : undefined;
  }

  async saveConfiguration(configuration: AutomodConfiguration): Promise<void> {
    this.configurations.set(
      `${configuration.botId}:${configuration.guildId}`,
      structuredClone(configuration),
    );
  }

  async recordViolation(
    input: Omit<AutomodViolation, "id" | "createdAt">,
    windowStart: Date,
  ): Promise<{ violation: AutomodViolation; count: number }> {
    const violation: AutomodViolation = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: new Date(),
    };
    this.violations.push(violation);
    const count = this.violations.filter(
      (item) =>
        item.botId === input.botId &&
        item.guildId === input.guildId &&
        item.memberId === input.memberId &&
        item.filter === input.filter &&
        item.createdAt >= windowStart,
    ).length;
    return { violation: structuredClone(violation), count };
  }

  async updateViolationAction(violationId: string, action: AutomodAction): Promise<void> {
    const violation = this.violations.find((item) => item.id === violationId);
    if (violation) violation.action = action;
  }
}
