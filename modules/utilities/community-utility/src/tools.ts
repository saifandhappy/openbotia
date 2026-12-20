export interface ColourValue {
  readonly hex: string;
  readonly integer: number;
  readonly rgb: Readonly<{ red: number; green: number; blue: number }>;
  readonly hsl: Readonly<{ hue: number; saturation: number; lightness: number }>;
}

export type ExternalUtilityResult<T> =
  | Readonly<{ status: "ok"; value: T }>
  | Readonly<{ status: "not_configured"; service: "translation" | "dictionary" | "discord" }>
  | Readonly<{ status: "unavailable"; reason: "quota" | "unsupported_language" | "permission" }>;

export interface TranslationProvider {
  readonly languages: readonly string[];
  translate(text: string, targetLanguage: string): Promise<string>;
}

export interface DictionaryProvider {
  define(word: string): Promise<Readonly<Record<string, unknown>>>;
}

export class TranslationUtility {
  readonly #provider: TranslationProvider | undefined;
  readonly #dictionary: DictionaryProvider | undefined;
  readonly #usage = new Map<string, number>();
  readonly #dailyLimit: number;

  constructor(
    options: Readonly<{
      provider?: TranslationProvider;
      dictionary?: DictionaryProvider;
      dailyLimit?: number;
    }> = {},
  ) {
    this.#provider = options.provider;
    this.#dictionary = options.dictionary;
    this.#dailyLimit = options.dailyLimit ?? 25;
    if (!Number.isInteger(this.#dailyLimit) || this.#dailyLimit < 0) {
      throw new Error("Translation daily limit is invalid.");
    }
  }

  async translate(
    userId: string,
    targetLanguage: string,
    text: string,
    now = Date.now(),
  ): Promise<ExternalUtilityResult<string>> {
    if (!this.#provider) return { status: "not_configured", service: "translation" };
    const language = targetLanguage.trim().toLocaleLowerCase();
    if (!this.#provider.languages.map((item) => item.toLocaleLowerCase()).includes(language)) {
      return { status: "unavailable", reason: "unsupported_language" };
    }
    if (text.length === 0 || text.length > 10_000) {
      throw new Error("Text to translate must contain 1 to 10000 characters.");
    }
    const key = `${userId}\0${new Date(now).toISOString().slice(0, 10)}`;
    const usage = this.#usage.get(key) ?? 0;
    if (usage >= this.#dailyLimit) return { status: "unavailable", reason: "quota" };
    this.#usage.set(key, usage + 1);
    return {
      status: "ok",
      value: await this.#provider.translate(text, language),
    };
  }

  async define(word: string): Promise<ExternalUtilityResult<Readonly<Record<string, unknown>>>> {
    if (!this.#dictionary) return { status: "not_configured", service: "dictionary" };
    if (!/^[\p{L}'-]{1,100}$/u.test(word)) {
      throw new Error("Dictionary words contain 1 to 100 letters, apostrophes, or hyphens.");
    }
    return { status: "ok", value: await this.#dictionary.define(word) };
  }
}

export interface BirthdayProfile {
  readonly userId: string;
  readonly month: number;
  readonly day: number;
  readonly year?: number;
  readonly hiddenGuildIds: readonly string[];
}

export interface BirthdayServerConfiguration {
  readonly guildId: string;
  readonly timezone: string;
  readonly announcementChannelId?: string;
  readonly birthdayRoleId?: string;
  readonly announcementScript?: string;
}

export interface BirthdayAnnouncement {
  readonly userId: string;
  readonly channelId?: string;
  readonly roleId?: string;
  readonly content: string;
}

export class BirthdayRegistry {
  readonly #profiles = new Map<string, BirthdayProfile>();
  readonly #servers = new Map<string, BirthdayServerConfiguration>();

  setBirthday(userId: string, value: string): BirthdayProfile {
    const parsed = parseBirthday(value);
    const profile: BirthdayProfile = {
      userId,
      month: parsed.month,
      day: parsed.day,
      hiddenGuildIds: this.#profiles.get(userId)?.hiddenGuildIds ?? [],
      ...(parsed.year !== undefined ? { year: parsed.year } : {}),
    };
    this.#profiles.set(userId, profile);
    return structuredClone(profile);
  }

  setVisibility(userId: string, guildId: string, hidden: boolean): BirthdayProfile {
    const profile = this.requireProfile(userId);
    const hiddenGuildIds = hidden
      ? [...new Set([...profile.hiddenGuildIds, guildId])]
      : profile.hiddenGuildIds.filter((id) => id !== guildId);
    const updated = { ...profile, hiddenGuildIds };
    this.#profiles.set(userId, updated);
    return structuredClone(updated);
  }

  get(userId: string, guildId?: string): Omit<BirthdayProfile, "year"> | undefined {
    const profile = this.#profiles.get(userId);
    if (!profile || (guildId !== undefined && profile.hiddenGuildIds.includes(guildId))) {
      return undefined;
    }
    return {
      userId,
      month: profile.month,
      day: profile.day,
      hiddenGuildIds: [...profile.hiddenGuildIds],
    };
  }

  reset(userId: string): boolean {
    return this.#profiles.delete(userId);
  }

  configureServer(configuration: BirthdayServerConfiguration): BirthdayServerConfiguration {
    assertTimeZone(configuration.timezone);
    if (
      configuration.announcementScript !== undefined &&
      (configuration.announcementScript.length === 0 ||
        configuration.announcementScript.length > 12_000)
    ) {
      throw new Error("Birthday announcement scripts contain 1 to 12000 characters.");
    }
    this.#servers.set(configuration.guildId, structuredClone(configuration));
    return structuredClone(configuration);
  }

  announcements(
    input: Readonly<{
      guildId: string;
      memberIds: readonly string[];
      now: Date;
    }>,
  ): readonly BirthdayAnnouncement[] {
    const server = this.#servers.get(input.guildId);
    if (!server) throw new Error("Birthday server settings are not configured.");
    const local = zonedDate(input.now, server.timezone);
    return input.memberIds.flatMap((memberId) => {
      const profile = this.#profiles.get(memberId);
      if (
        !profile ||
        profile.hiddenGuildIds.includes(input.guildId) ||
        profile.month !== local.month ||
        profile.day !== local.day
      ) {
        return [];
      }
      const content = (server.announcementScript ?? "Happy birthday, {user}!").replaceAll(
        "{user}",
        `<@${memberId}>`,
      );
      return [
        {
          userId: memberId,
          ...(server.announcementChannelId !== undefined
            ? { channelId: server.announcementChannelId }
            : {}),
          ...(server.birthdayRoleId !== undefined ? { roleId: server.birthdayRoleId } : {}),
          content,
        },
      ];
    });
  }

  listUpcoming(
    guildId: string,
    memberIds: readonly string[],
    after: Date,
    timezone: string,
  ): readonly Readonly<{ userId: string; month: number; day: number; inDays: number }>[] {
    assertTimeZone(timezone);
    const local = zonedDate(after, timezone);
    return memberIds
      .flatMap((memberId) => {
        const profile = this.#profiles.get(memberId);
        if (!profile || profile.hiddenGuildIds.includes(guildId)) return [];
        const next = nextBirthday(profile, local, timezone);
        return [
          {
            userId: memberId,
            month: profile.month,
            day: profile.day,
            inDays: Math.ceil((next.getTime() - after.getTime()) / 86_400_000),
          },
        ];
      })
      .sort((left, right) => left.inDays - right.inDays);
  }

  private requireProfile(userId: string): BirthdayProfile {
    const profile = this.#profiles.get(userId);
    if (!profile) throw new Error("This user does not have a birthday set.");
    return profile;
  }
}

export interface HighlightSubscription {
  readonly keyword: string;
  readonly blockedMemberIds: readonly string[];
}

export interface HighlightMessage {
  readonly guildId: string;
  readonly channelId: string;
  readonly messageId: string;
  readonly authorId: string;
  readonly content: string;
  readonly authorIsBot: boolean;
  readonly jumpUrl: string;
}

export interface HighlightNotification {
  readonly memberId: string;
  readonly keyword: string;
  readonly excerpt: string;
  readonly jumpUrl: string;
  readonly directMessage: true;
  readonly allowedMentions: readonly never[];
}

export class HighlightRegistry {
  readonly #subscriptions = new Map<string, HighlightSubscription[]>();
  readonly #maximum: number;

  constructor(maximum = 20) {
    if (!Number.isInteger(maximum) || maximum < 1 || maximum > 1_000) {
      throw new Error("Highlight maximum is invalid.");
    }
    this.#maximum = maximum;
  }

  add(guildId: string, memberId: string, keyword: string): HighlightSubscription {
    const normalized = normalizeHighlight(keyword);
    const key = memberKey(guildId, memberId);
    const entries = this.#subscriptions.get(key) ?? [];
    if (entries.some((entry) => entry.keyword === normalized)) {
      throw new Error("That highlight already exists.");
    }
    if (entries.length >= this.#maximum) throw new Error("The highlight limit has been reached.");
    const subscription = { keyword: normalized, blockedMemberIds: [] };
    this.#subscriptions.set(key, [...entries, subscription]);
    return subscription;
  }

  remove(guildId: string, memberId: string, keyword: string): boolean {
    const key = memberKey(guildId, memberId);
    const entries = this.#subscriptions.get(key) ?? [];
    const normalized = normalizeHighlight(keyword);
    const retained = entries.filter((entry) => entry.keyword !== normalized);
    if (retained.length === entries.length) return false;
    this.#subscriptions.set(key, retained);
    return true;
  }

  list(guildId: string, memberId: string): readonly HighlightSubscription[] {
    return (this.#subscriptions.get(memberKey(guildId, memberId)) ?? []).map((entry) =>
      structuredClone(entry),
    );
  }

  block(guildId: string, memberId: string, blockedMemberId: string): void {
    const key = memberKey(guildId, memberId);
    this.#subscriptions.set(
      key,
      (this.#subscriptions.get(key) ?? []).map((entry) => ({
        ...entry,
        blockedMemberIds: [...new Set([...entry.blockedMemberIds, blockedMemberId])],
      })),
    );
  }

  notifications(
    input: Readonly<{
      message: HighlightMessage;
      visibleMemberIds: readonly string[];
      activeChannelMemberIds: readonly string[];
    }>,
  ): readonly HighlightNotification[] {
    if (input.message.authorIsBot) return [];
    const notifications: HighlightNotification[] = [];
    for (const memberId of new Set(input.visibleMemberIds)) {
      if (memberId === input.message.authorId || input.activeChannelMemberIds.includes(memberId)) {
        continue;
      }
      for (const subscription of this.#subscriptions.get(
        memberKey(input.message.guildId, memberId),
      ) ?? []) {
        if (subscription.blockedMemberIds.includes(input.message.authorId)) continue;
        const matcher = new RegExp(
          `(?:^|[^\\p{L}\\p{N}_])${escapeRegExp(subscription.keyword)}(?=$|[^\\p{L}\\p{N}_])`,
          "iu",
        );
        if (!matcher.test(input.message.content)) continue;
        notifications.push({
          memberId,
          keyword: subscription.keyword,
          excerpt: sanitizeExcerpt(input.message.content),
          jumpUrl: input.message.jumpUrl,
          directMessage: true,
          allowedMentions: [],
        });
      }
    }
    return notifications;
  }
}

export function parseColour(source: string): ColourValue {
  const named: Readonly<Record<string, string>> = {
    red: "ed4245",
    green: "57f287",
    blue: "5865f2",
    yellow: "fee75c",
    blurple: "5865f2",
    white: "ffffff",
    black: "000000",
    orange: "f47b20",
    purple: "9b59b6",
  };
  const normalized = source.trim().toLocaleLowerCase().replace(/^#/u, "");
  const hex =
    named[normalized] ??
    (/^[0-9a-f]{3}$/u.test(normalized)
      ? [...normalized].map((character) => character + character).join("")
      : /^[0-9a-f]{6}$/u.test(normalized)
        ? normalized
        : undefined);
  if (!hex) throw new Error("Colour must be a CSS-style hex value or a supported name.");
  const integer = Number.parseInt(hex, 16);
  const red = (integer >> 16) & 255;
  const green = (integer >> 8) & 255;
  const blue = integer & 255;
  return {
    hex: `#${hex.toLocaleUpperCase()}`,
    integer,
    rgb: { red, green, blue },
    hsl: rgbToHsl(red, green, blue),
  };
}

export function discordTimestamp(
  value: string,
  style: "t" | "T" | "d" | "D" | "f" | "F" | "R" = "F",
  options: Readonly<{ timezone?: string; now?: number }> = {},
): string {
  const now = options.now ?? Date.now();
  const timezone = options.timezone ?? "UTC";
  let instant: number;
  try {
    instant = now + parseTimestampDuration(value);
  } catch {
    const direct = Date.parse(value);
    if (Number.isFinite(direct) && (/[zZ]|[+-]\d{2}:\d{2}$/u.test(value) || timezone === "UTC")) {
      instant = direct;
    } else {
      instant = parseLocalDateTime(value, timezone);
    }
  }
  if (!Number.isSafeInteger(instant) || Number.isNaN(new Date(instant).getTime())) {
    throw new Error("Timestamp date is invalid.");
  }
  return `<t:${Math.floor(instant / 1_000)}:${style}>`;
}

export function parseBirthday(value: string): Readonly<{
  month: number;
  day: number;
  year?: number;
}> {
  const full = /^(\d{4})-(\d{1,2})-(\d{1,2})$/u.exec(value.trim());
  const short = /^(\d{1,2})-(\d{1,2})$/u.exec(value.trim());
  const year = full ? Number(full[1]) : undefined;
  const month = Number(full?.[2] ?? short?.[1]);
  const day = Number(full?.[3] ?? short?.[2]);
  if (!full && !short) throw new Error('Birthday uses "MM-DD" or "YYYY-MM-DD".');
  if (year !== undefined && (year < 1900 || year >= new Date().getUTCFullYear())) {
    throw new Error("Birth year is invalid and is never shown to others.");
  }
  const maximum = new Date(Date.UTC(year ?? 2000, month, 0)).getUTCDate();
  if (
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12 ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > maximum
  ) {
    throw new Error("Birthday date is invalid.");
  }
  return {
    month,
    day,
    ...(year !== undefined ? { year } : {}),
  };
}

export function unavailableDiscordUtility(
  tool: "poll" | "first_message",
): ExternalUtilityResult<never> {
  if (tool !== "poll" && tool !== "first_message") throw new Error("Unknown Discord utility.");
  return { status: "not_configured", service: "discord" };
}

function rgbToHsl(red: number, green: number, blue: number): ColourValue["hsl"] {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const maximum = Math.max(r, g, b);
  const minimum = Math.min(r, g, b);
  const lightness = (maximum + minimum) / 2;
  const difference = maximum - minimum;
  if (difference === 0) return { hue: 0, saturation: 0, lightness: Math.round(lightness * 100) };
  const saturation = difference / (1 - Math.abs(2 * lightness - 1));
  let hue: number;
  if (maximum === r) hue = 60 * (((g - b) / difference) % 6);
  else if (maximum === g) hue = 60 * ((b - r) / difference + 2);
  else hue = 60 * ((r - g) / difference + 4);
  return {
    hue: Math.round((hue + 360) % 360),
    saturation: Math.round(saturation * 100),
    lightness: Math.round(lightness * 100),
  };
}

function normalizeHighlight(value: string): string {
  const normalized = value.trim().toLocaleLowerCase().replace(/\s+/gu, " ");
  if (normalized.length === 0 || normalized.length > 100) {
    throw new Error("Highlight keywords contain 1 to 100 characters.");
  }
  return normalized;
}

function memberKey(guildId: string, memberId: string): string {
  return `${guildId}\0${memberId}`;
}

function sanitizeExcerpt(value: string): string {
  return stripControlCharacters(value)
    .replace(/@(everyone|here)/giu, "@\u200B$1")
    .replace(/<@!?(\d+)>/gu, "<@\u200B$1>")
    .replace(/<@&(\d+)>/gu, "<@\u200B&$1>")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 300);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function assertTimeZone(timezone: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
  } catch {
    throw new Error(`Unknown timezone "${timezone}".`);
  }
}

function zonedDate(
  date: Date,
  timezone: string,
): Readonly<{
  year: number;
  month: number;
  day: number;
}> {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return {
    year: Number(values["year"]),
    month: Number(values["month"]),
    day: Number(values["day"]),
  };
}

function nextBirthday(
  profile: BirthdayProfile,
  local: Readonly<{ year: number; month: number; day: number }>,
  timezone: string,
): Date {
  for (const year of [local.year, local.year + 1]) {
    const day = profile.month === 2 && profile.day === 29 && !isLeapYear(year) ? 28 : profile.day;
    const candidate = zonedDateTimeToUtc(year, profile.month, day, 0, 0, timezone);
    if (
      year > local.year ||
      profile.month > local.month ||
      (profile.month === local.month && day >= local.day)
    ) {
      return candidate;
    }
  }
  throw new Error("Could not calculate the next birthday.");
}

function parseLocalDateTime(value: string, timezone: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/u.exec(value.trim());
  if (!match) throw new Error('Timestamp uses an ISO value or "YYYY-MM-DD HH:mm".');
  return zonedDateTimeToUtc(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    timezone,
  ).getTime();
}

function zonedDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): Date {
  assertTimeZone(timezone);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  const civil = new Date(target);
  if (
    civil.getUTCFullYear() !== year ||
    civil.getUTCMonth() !== month - 1 ||
    civil.getUTCDate() !== day ||
    civil.getUTCHours() !== hour ||
    civil.getUTCMinutes() !== minute
  ) {
    throw new Error("Local date and time are invalid.");
  }
  let candidate = target;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const local = zonedDateParts(new Date(candidate), timezone);
    const observed = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
    const correction = target - observed;
    if (correction === 0) return new Date(candidate);
    candidate += correction;
  }
  throw new Error("That local time does not exist in the selected timezone.");
}

function zonedDateParts(
  date: Date,
  timezone: string,
): Readonly<{ year: number; month: number; day: number; hour: number; minute: number }> {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return {
    year: Number(values["year"]),
    month: Number(values["month"]),
    day: Number(values["day"]),
    hour: Number(values["hour"]),
    minute: Number(values["minute"]),
  };
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function parseTimestampDuration(value: string): number {
  const units = { w: 7 * 86_400_000, d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000 } as const;
  let cursor = 0;
  let total = 0;
  const pattern = /(\d+(?:\.\d+)?)\s*([wdhms])/gy;
  while (cursor < value.length) {
    pattern.lastIndex = cursor;
    const match = pattern.exec(value);
    if (!match) throw new Error(`Invalid timestamp duration "${value}".`);
    total += Number(match[1]) * units[match[2] as keyof typeof units];
    cursor = pattern.lastIndex;
  }
  if (!Number.isSafeInteger(total) || total <= 0)
    throw new Error(`Invalid timestamp duration "${value}".`);
  return total;
}

function stripControlCharacters(value: string): string {
  return [...value]
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint < 32 || codePoint === 127 ? " " : character;
    })
    .join("");
}
