import { createHash, randomInt } from "node:crypto";

export const MINIMUM_GIVEAWAY_MS = 10_000;
export const MAXIMUM_GIVEAWAY_MS = 30 * 86_400_000;
export const MINIMUM_CLAIM_MS = 60_000;
export const MAXIMUM_CLAIM_MS = 7 * 86_400_000;

export interface GiveawayRequirements {
  readonly requiredRoleIds?: readonly string[];
  readonly minimumLevel?: number;
  readonly maximumLevel?: number;
  readonly minimumAccountAgeMs?: number;
  readonly minimumGuildAgeMs?: number;
  readonly hostMayWin?: boolean;
  readonly blacklistedMemberIds?: readonly string[];
  readonly blacklistedRoleIds?: readonly string[];
  readonly bonusEntriesByRole?: Readonly<Record<string, number>>;
}

export interface GiveawayConfiguration {
  readonly id: string;
  readonly hostId: string;
  readonly prize: string;
  readonly winnerCount: number;
  readonly startedAt: number;
  readonly endsAt: number;
  readonly claimWindowMs?: number;
  readonly maxClaimRetries?: number;
  readonly requirements?: GiveawayRequirements;
}

export interface GiveawayMember {
  readonly id: string;
  readonly roleIds: readonly string[];
  readonly level?: number;
  readonly accountCreatedAt: number;
  readonly guildJoinedAt: number;
}

export interface GiveawayEntry {
  readonly member: GiveawayMember;
  readonly weight: number;
  readonly enteredAt: number;
}

export interface DrawEvidence {
  readonly entrantCount: number;
  readonly weightedEntryCount: number;
  readonly entrantHash: string;
  readonly randomValues: readonly number[];
  readonly winnerIds: readonly string[];
}

export interface GiveawayWinner {
  readonly memberId: string;
  readonly selectedAt: number;
  readonly state: "selected" | "claimed" | "expired";
  readonly claimDeadline?: number;
  readonly round: number;
}

export interface GiveawaySnapshot {
  readonly configuration: GiveawayConfiguration;
  readonly state: "running" | "claiming" | "ended" | "cancelled";
  readonly entries: readonly GiveawayEntry[];
  readonly winners: readonly GiveawayWinner[];
  readonly evidence: readonly DrawEvidence[];
  readonly claimRetries: number;
}

export type EntryResult =
  | Readonly<{ kind: "entered"; weight: number }>
  | Readonly<{ kind: "already_entered"; action: "leave" }>
  | Readonly<{ kind: "left" }>
  | Readonly<{ kind: "rejected"; reason: string }>
  | Readonly<{ kind: "closed" }>;

export type RandomInteger = (exclusiveMaximum: number) => number;

export class GiveawayStateMachine {
  #configuration: GiveawayConfiguration;
  #state: GiveawaySnapshot["state"] = "running";
  readonly #entries = new Map<string, GiveawayEntry>();
  readonly #winners = new Map<string, GiveawayWinner>();
  readonly #evidence: DrawEvidence[] = [];
  #claimRetries = 0;

  constructor(configuration: GiveawayConfiguration) {
    this.#configuration = validateConfiguration(configuration);
  }

  get state(): GiveawaySnapshot {
    return {
      configuration: structuredClone(this.#configuration),
      state: this.#state,
      entries: [...this.#entries.values()].map((entry) => structuredClone(entry)),
      winners: [...this.#winners.values()].map((winner) => structuredClone(winner)),
      evidence: structuredClone(this.#evidence),
      claimRetries: this.#claimRetries,
    };
  }

  enter(member: GiveawayMember, now: number): EntryResult {
    if (this.#state !== "running" || now >= this.#configuration.endsAt) return { kind: "closed" };
    const existing = this.#entries.get(member.id);
    if (existing) return { kind: "already_entered", action: "leave" };
    const reason = eligibilityFailure(member, this.#configuration, now);
    if (reason) return { kind: "rejected", reason };
    const weight = bonusWeight(member.roleIds, this.#configuration.requirements);
    this.#entries.set(member.id, { member: structuredClone(member), weight, enteredAt: now });
    return { kind: "entered", weight };
  }

  leave(memberId: string): EntryResult {
    if (this.#state !== "running") return { kind: "closed" };
    if (!this.#entries.delete(memberId)) return { kind: "closed" };
    return { kind: "left" };
  }

  edit(
    input: Readonly<{
      prize?: string;
      winnerCount?: number;
      endsAt?: number;
    }>,
  ): GiveawayConfiguration {
    if (this.#state !== "running") throw new Error("Only a running giveaway can be edited.");
    this.#configuration = validateConfiguration({
      ...this.#configuration,
      ...(input.prize !== undefined ? { prize: input.prize } : {}),
      ...(input.winnerCount !== undefined ? { winnerCount: input.winnerCount } : {}),
      ...(input.endsAt !== undefined ? { endsAt: input.endsAt } : {}),
    });
    return structuredClone(this.#configuration);
  }

  end(
    now: number,
    members: ReadonlyMap<string, GiveawayMember> = currentEntryMembers(this.#entries),
    random: RandomInteger = secureRandomInteger,
  ): readonly GiveawayWinner[] {
    if (this.#state !== "running") throw new Error("Only a running giveaway can end.");
    const eligible = eligibleEntries(this.#entries, members, this.#configuration, now);
    const drawn = this.drawEligible(eligible, this.#configuration.winnerCount, now, random, 1);
    this.applyWinners(drawn, now);
    if (drawn.length === 0 || this.#configuration.claimWindowMs === undefined) {
      this.#state = "ended";
    } else {
      this.#state = "claiming";
    }
    return this.state.winners;
  }

  claim(memberId: string, now: number): boolean {
    if (this.#state !== "claiming") return false;
    const winner = this.#winners.get(memberId);
    if (
      !winner ||
      winner.state !== "selected" ||
      winner.claimDeadline === undefined ||
      now > winner.claimDeadline
    ) {
      return false;
    }
    this.#winners.set(memberId, { ...winner, state: "claimed" });
    if ([...this.#winners.values()].every((item) => item.state !== "selected"))
      this.#state = "ended";
    return true;
  }

  expireClaims(
    now: number,
    members: ReadonlyMap<string, GiveawayMember> = currentEntryMembers(this.#entries),
    random: RandomInteger = secureRandomInteger,
  ): readonly GiveawayWinner[] {
    if (this.#state !== "claiming") return [];
    const expired = [...this.#winners.values()].filter(
      (winner) =>
        winner.state === "selected" &&
        winner.claimDeadline !== undefined &&
        now > winner.claimDeadline,
    );
    for (const winner of expired) {
      this.#winners.set(winner.memberId, { ...winner, state: "expired" });
    }
    if (expired.length === 0) return [];
    this.#claimRetries += 1;
    const maximumRetries = this.#configuration.maxClaimRetries ?? 3;
    let replacements: GiveawayWinner[] = [];
    if (this.#claimRetries <= maximumRetries) {
      const eligible = eligibleEntries(this.#entries, members, this.#configuration, now).filter(
        (entry) => !this.#winners.has(entry.member.id),
      );
      replacements = this.drawEligible(
        eligible,
        expired.length,
        now,
        random,
        this.#claimRetries + 1,
      );
      this.applyWinners(replacements, now);
    }
    if ([...this.#winners.values()].filter((winner) => winner.state === "selected").length === 0) {
      this.#state = "ended";
    }
    return [...replacements];
  }

  reroll(
    count: number,
    now: number,
    members: ReadonlyMap<string, GiveawayMember> = currentEntryMembers(this.#entries),
    random: RandomInteger = secureRandomInteger,
  ): readonly GiveawayWinner[] {
    if (this.#state !== "ended") throw new Error("A giveaway must be ended before rerolling.");
    if (!Number.isInteger(count) || count < 1 || count > 50) {
      throw new Error("Reroll count must be from 1 to 50.");
    }
    const eligible = eligibleEntries(this.#entries, members, this.#configuration, now).filter(
      (entry) => !this.#winners.has(entry.member.id),
    );
    const drawn = this.drawEligible(eligible, count, now, random, this.#evidence.length + 1);
    for (const winner of drawn) this.#winners.set(winner.memberId, { ...winner });
    return drawn;
  }

  cancel(): void {
    if (this.#state !== "running") {
      throw new Error("Only a running giveaway can be cancelled.");
    }
    this.#state = "cancelled";
  }

  private applyWinners(winners: readonly GiveawayWinner[], now: number): void {
    const claimWindow = this.#configuration.claimWindowMs;
    for (const winner of winners) {
      this.#winners.set(
        winner.memberId,
        claimWindow === undefined
          ? winner
          : {
              ...winner,
              claimDeadline: now + claimWindow,
            },
      );
    }
  }

  private drawEligible(
    eligible: readonly GiveawayEntry[],
    count: number,
    now: number,
    random: RandomInteger,
    round: number,
  ): GiveawayWinner[] {
    const candidates = [...eligible];
    const randomValues: number[] = [];
    const selected: GiveawayWinner[] = [];
    for (let index = 0; index < Math.min(count, candidates.length); index += 1) {
      const total = candidates.reduce((sum, entry) => sum + entry.weight, 0);
      const roll = random(total);
      if (!Number.isInteger(roll) || roll < 0 || roll >= total) {
        throw new Error("Random source returned a value outside its required range.");
      }
      randomValues.push(roll);
      let threshold = roll;
      let selectedIndex = candidates.findIndex((entry) => {
        threshold -= entry.weight;
        return threshold < 0;
      });
      if (selectedIndex < 0) selectedIndex = candidates.length - 1;
      const entry = candidates[selectedIndex];
      if (!entry) break;
      selected.push({ memberId: entry.member.id, selectedAt: now, state: "selected", round });
      candidates.splice(selectedIndex, 1);
    }
    this.#evidence.push(
      drawEvidence(
        eligible,
        count,
        randomValues,
        selected.map((winner) => winner.memberId),
      ),
    );
    return selected;
  }
}

export function secureRandomInteger(exclusiveMaximum: number): number {
  if (!Number.isInteger(exclusiveMaximum) || exclusiveMaximum < 1) {
    throw new Error("Random maximum must be a positive integer.");
  }
  return randomInt(exclusiveMaximum);
}

export function drawEvidence(
  eligible: readonly GiveawayEntry[],
  requestedWinners: number,
  randomValues: readonly number[],
  winnerIds: readonly string[],
): DrawEvidence {
  const normalized = [...eligible]
    .map((entry) => ({ memberId: entry.member.id, weight: entry.weight }))
    .sort((left, right) => left.memberId.localeCompare(right.memberId));
  return {
    entrantCount: normalized.length,
    weightedEntryCount: normalized.reduce((sum, entry) => sum + entry.weight, 0),
    entrantHash: createHash("sha256").update(JSON.stringify(normalized)).digest("hex"),
    randomValues: [...randomValues],
    winnerIds: winnerIds.slice(0, requestedWinners),
  };
}

export function renderGiveawayTemplate(
  template: string,
  variables: Readonly<{
    entries: number;
    endsAt: string;
    winners: number;
    ended: boolean;
    host: string;
  }>,
): string {
  return template
    .replaceAll("{entries}", String(variables.entries))
    .replaceAll("{ends}", variables.endsAt)
    .replaceAll("{winners}", String(variables.winners))
    .replaceAll("{ended}", variables.ended ? "ended" : "running")
    .replaceAll("{host}", variables.host)
    .replace(/@(everyone|here)/giu, "@\u200b$1");
}

export function parseGiveawayStart(source: string): Readonly<{
  durationMs: number;
  winners: number;
  prize: string;
  requirements: GiveawayRequirements;
  claimWindowMs?: number;
  hostId?: string;
  channelId?: string;
  preset?: string;
  imageUrl?: string;
  colour?: string;
  description?: string;
}> {
  const tokens = tokenize(source);
  const duration = tokens.shift();
  const winnerValue = tokens.shift();
  if (duration === undefined || winnerValue === undefined) {
    throw new Error('Giveaway syntax is "<duration> <winners> <prize> [flags]".');
  }
  const durationMs = parseDurationLiteral(duration);
  if (durationMs < MINIMUM_GIVEAWAY_MS || durationMs > MAXIMUM_GIVEAWAY_MS) {
    throw new Error("Giveaway duration must be from 10 seconds to 30 days.");
  }
  const winners = Number(winnerValue);
  if (!Number.isInteger(winners) || winners < 1 || winners > 50) {
    throw new Error("Giveaway winners must be from 1 to 50.");
  }
  const requiredRoleIds: string[] = [];
  const blacklistedRoleIds: string[] = [];
  const bonusEntriesByRole: Record<string, number> = {};
  let minimumLevel: number | undefined;
  let maximumLevel: number | undefined;
  let minimumAccountAgeMs: number | undefined;
  let minimumGuildAgeMs: number | undefined;
  let claimWindowMs: number | undefined;
  let hostId: string | undefined;
  let channelId: string | undefined;
  let preset: string | undefined;
  let imageUrl: string | undefined;
  let colour: string | undefined;
  let description: string | undefined;
  const prizeParts: string[] = [];

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    if (!token.startsWith("--")) {
      prizeParts.push(token);
      continue;
    }
    const value = tokens[index + 1];
    if (value === undefined) throw new Error(`${token} needs a value.`);
    index += 1;
    if (token === "--role") requiredRoleIds.push(value);
    else if (token === "--minlevel") minimumLevel = parseNonNegative(value, token);
    else if (token === "--maxlevel") maximumLevel = parseNonNegative(value, token);
    else if (token === "--age") minimumAccountAgeMs = parseDurationLiteral(value);
    else if (token === "--stay") minimumGuildAgeMs = parseDurationLiteral(value);
    else if (token === "--claim") claimWindowMs = parseDurationLiteral(value);
    else if (token === "--host") hostId = value;
    else if (token === "--channel") channelId = value;
    else if (token === "--preset") {
      if (value.length > 100) throw new Error("Preset names contain at most 100 characters.");
      preset = value;
    } else if (token === "--image") imageUrl = validateHttpsInput(value, "Giveaway image");
    else if (token === "--colour") {
      if (!/^#?[0-9a-f]{6}$/iu.test(value))
        throw new Error("--colour expects a six-digit hex value.");
      colour = `#${value.replace(/^#/u, "").toLocaleLowerCase()}`;
    } else if (token === "--description") {
      if (value.length === 0 || value.length > 1_000) {
        throw new Error("Giveaway descriptions contain 1 to 1000 characters.");
      }
      description = value;
    } else if (token === "--bonus") {
      const separator = value.lastIndexOf(":");
      const roleId = value.slice(0, separator);
      const count = Number(value.slice(separator + 1));
      if (separator < 1 || !Number.isInteger(count) || count < 1 || count > 99) {
        throw new Error("--bonus expects <role>:<entries> with 1 to 99 extra entries.");
      }
      bonusEntriesByRole[roleId] = count;
    } else {
      throw new Error(`Unsupported giveaway flag "${token}".`);
    }
  }
  if (minimumLevel !== undefined && maximumLevel !== undefined && minimumLevel > maximumLevel) {
    throw new Error("Minimum level cannot exceed maximum level.");
  }
  if (
    claimWindowMs !== undefined &&
    (claimWindowMs < MINIMUM_CLAIM_MS || claimWindowMs > MAXIMUM_CLAIM_MS)
  ) {
    throw new Error("Claim window must be from 1 minute to 7 days.");
  }
  const prize = prizeParts.join(" ").trim();
  if (prize.length === 0 || prize.length > 500)
    throw new Error("Prize must contain 1 to 500 characters.");
  return {
    durationMs,
    winners,
    prize,
    requirements: {
      ...(requiredRoleIds.length > 0 ? { requiredRoleIds } : {}),
      ...(minimumLevel !== undefined ? { minimumLevel } : {}),
      ...(maximumLevel !== undefined ? { maximumLevel } : {}),
      ...(minimumAccountAgeMs !== undefined ? { minimumAccountAgeMs } : {}),
      ...(minimumGuildAgeMs !== undefined ? { minimumGuildAgeMs } : {}),
      ...(blacklistedRoleIds.length > 0 ? { blacklistedRoleIds } : {}),
      ...(Object.keys(bonusEntriesByRole).length > 0 ? { bonusEntriesByRole } : {}),
    },
    ...(claimWindowMs !== undefined ? { claimWindowMs } : {}),
    ...(hostId !== undefined ? { hostId } : {}),
    ...(channelId !== undefined ? { channelId } : {}),
    ...(preset !== undefined ? { preset } : {}),
    ...(imageUrl !== undefined ? { imageUrl } : {}),
    ...(colour !== undefined ? { colour } : {}),
    ...(description !== undefined ? { description } : {}),
  };
}

function validateConfiguration(configuration: GiveawayConfiguration): GiveawayConfiguration {
  if (!configuration.id) throw new Error("Giveaway id is required.");
  if (!configuration.hostId) throw new Error("Giveaway host is required.");
  if (configuration.prize.trim().length === 0 || configuration.prize.length > 500) {
    throw new Error("Giveaway prize must contain 1 to 500 characters.");
  }
  if (
    !Number.isInteger(configuration.winnerCount) ||
    configuration.winnerCount < 1 ||
    configuration.winnerCount > 50
  ) {
    throw new Error("Giveaway winners must be from 1 to 50.");
  }
  const duration = configuration.endsAt - configuration.startedAt;
  if (
    !Number.isSafeInteger(duration) ||
    duration < MINIMUM_GIVEAWAY_MS ||
    duration > MAXIMUM_GIVEAWAY_MS
  ) {
    throw new Error("Giveaway duration must be from 10 seconds to 30 days.");
  }
  if (
    configuration.claimWindowMs !== undefined &&
    (!Number.isInteger(configuration.claimWindowMs) ||
      configuration.claimWindowMs < MINIMUM_CLAIM_MS ||
      configuration.claimWindowMs > MAXIMUM_CLAIM_MS)
  ) {
    throw new Error("Giveaway claim window must be from 1 minute to 7 days.");
  }
  return structuredClone(configuration);
}

function eligibilityFailure(
  member: GiveawayMember,
  configuration: GiveawayConfiguration,
  now: number,
): string | undefined {
  const requirements = configuration.requirements;
  if (requirements?.blacklistedMemberIds?.includes(member.id)) return "You are not eligible.";
  if (member.roleIds.some((role) => requirements?.blacklistedRoleIds?.includes(role))) {
    return "Your role is not eligible.";
  }
  if (
    requirements?.requiredRoleIds &&
    !requirements.requiredRoleIds.every((role) => member.roleIds.includes(role))
  ) {
    return "A required role is missing.";
  }
  const level = member.level ?? 0;
  if (requirements?.minimumLevel !== undefined && level < requirements.minimumLevel) {
    return `The minimum level is ${requirements.minimumLevel}.`;
  }
  if (requirements?.maximumLevel !== undefined && level > requirements.maximumLevel) {
    return `The maximum level is ${requirements.maximumLevel}.`;
  }
  if (
    requirements?.minimumAccountAgeMs !== undefined &&
    now - member.accountCreatedAt < requirements.minimumAccountAgeMs
  ) {
    return "This account is too new.";
  }
  if (
    requirements?.minimumGuildAgeMs !== undefined &&
    now - member.guildJoinedAt < requirements.minimumGuildAgeMs
  ) {
    return "You have not been in this server long enough.";
  }
  if (member.id === configuration.hostId && !requirements?.hostMayWin) {
    return "The giveaway host cannot win.";
  }
  return undefined;
}

function eligibleEntries(
  entries: ReadonlyMap<string, GiveawayEntry>,
  members: ReadonlyMap<string, GiveawayMember>,
  configuration: GiveawayConfiguration,
  now: number,
): GiveawayEntry[] {
  return [...entries.values()].filter((entry) => {
    const member = members.get(entry.member.id);
    return member !== undefined && eligibilityFailure(member, configuration, now) === undefined;
  });
}

function currentEntryMembers(
  entries: ReadonlyMap<string, GiveawayEntry>,
): ReadonlyMap<string, GiveawayMember> {
  return new Map([...entries.values()].map((entry) => [entry.member.id, entry.member]));
}

function bonusWeight(roles: readonly string[], requirements?: GiveawayRequirements): number {
  let weight = 1;
  for (const role of roles) weight += requirements?.bonusEntriesByRole?.[role] ?? 0;
  return Math.min(weight, 100);
}

function parseDurationLiteral(source: string): number {
  const units = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 7 * 86_400_000 } as const;
  let cursor = 0;
  let duration = 0;
  const pattern = /(\d+(?:\.\d+)?)\s*([smhdw])/guy;
  while (cursor < source.length) {
    pattern.lastIndex = cursor;
    const match = pattern.exec(source);
    if (!match) throw new Error(`Invalid duration "${source}".`);
    duration += Number(match[1]) * units[match[2] as keyof typeof units];
    cursor = pattern.lastIndex;
  }
  if (!Number.isSafeInteger(duration) || duration <= 0)
    throw new Error(`Invalid duration "${source}".`);
  return duration;
}

function parseNonNegative(value: string, flag: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0)
    throw new Error(`${flag} expects a non-negative integer.`);
  return number;
}

function validateHttpsInput(value: string, label: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} URL is invalid.`);
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error(`${label} URL must use HTTPS without credentials.`);
  }
  return value;
}

function tokenize(source: string): string[] {
  const matches = source.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/gu);
  return (matches ?? []).map((token) => {
    const quote = token[0];
    return quote === token.at(-1) && (quote === '"' || quote === "'") ? token.slice(1, -1) : token;
  });
}
