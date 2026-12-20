export interface SwearJarEvent {
  memberId: string;
  text: string;
  optedOut?: boolean;
  ignoredChannel?: boolean;
  ignoredRole?: boolean;
  removedByAutomod?: boolean;
}

export interface SlurPolicyAdapter {
  isBlocked(word: string): Promise<boolean>;
}

export interface PlayMoneyFineAdapter {
  transferToJar(memberId: string, amount: bigint, availableWallet: bigint): Promise<bigint>;
}

export interface SwearJarCounts {
  byMember: Readonly<Record<string, number>>;
  byWord: Readonly<Record<string, number>>;
  total: number;
}

export interface SwearJarTally {
  matches: readonly { word: string; count: number }[];
  alert: boolean;
}
const LEET_MAP: Readonly<Record<string, string>> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
};

export function normalizeSwearText(text: string): string {
  return [...text.normalize("NFKC").toLocaleLowerCase("en")]
    .filter((character) => !/[\u200b-\u200d\u2060\ufeff]/u.test(character))
    .map((character) => LEET_MAP[character] ?? character)
    .join("");
}

export function matchSwearWords(
  text: string,
  configuredWords: readonly string[],
): readonly { word: string; count: number }[] {
  const normalized = normalizeSwearText(text);
  const words = [...new Set(configuredWords.map(normalizeWord).filter(Boolean))].sort();
  const matches: { word: string; count: number }[] = [];
  for (const word of words) {
    const pattern = [...word]
      .map((character) => escapeRegularExpression(character))
      .join("[\\s._-]*");
    const expression = new RegExp(`(?:^|[^a-z])(${pattern})(?=$|[^a-z])`, "gu");
    let count = 0;
    let match: RegExpExecArray | null;
    while ((match = expression.exec(normalized)) !== null) {
      count += 1;
      if (match[0].length === 0) {
        expression.lastIndex += 1;
      }
    }
    if (count > 0) {
      matches.push({ word, count });
    }
  }
  return matches;
}

export function countSwearJarEvent(
  event: SwearJarEvent,
  configuredWords: readonly string[],
  alertLimiter: (memberId: string) => boolean,
): SwearJarTally | undefined {
  if (event.optedOut || event.ignoredChannel || event.ignoredRole || event.removedByAutomod) {
    return undefined;
  }
  const matches = matchSwearWords(event.text, configuredWords);
  if (matches.length === 0) {
    return undefined;
  }
  return { matches, alert: alertLimiter(event.memberId) };
}

export function updateSwearJarCounts(
  previous: Readonly<Record<string, Readonly<Record<string, number>>>>,
  memberId: string,
  matches: readonly { word: string; count: number }[],
): Readonly<Record<string, Readonly<Record<string, number>>>> {
  const existing = { ...(previous[memberId] ?? {}) };
  for (const match of matches) {
    existing[match.word] = (existing[match.word] ?? 0) + match.count;
  }
  return { ...previous, [memberId]: existing };
}

export async function addSwearWord(
  rawWord: string,
  configuredWords: readonly string[],
  policy: SlurPolicyAdapter,
): Promise<readonly string[]> {
  const word = normalizeWord(rawWord);
  if (!/^[a-z]{2,32}$/u.test(word)) {
    throw new Error("Swear jar words must contain 2 to 32 letters.");
  }
  if (await policy.isBlocked(word)) {
    throw new Error("Blocked words cannot be added to a swear jar.");
  }
  return [...new Set([...configuredWords.map(normalizeWord), word])].sort();
}

export function swearFine(configuredFine: bigint, wallet: bigint, matchCount: number): bigint {
  if (configuredFine < 0n || wallet < 0n || matchCount < 0) {
    throw new Error("Fine inputs cannot be negative.");
  }
  const requested = configuredFine * BigInt(matchCount);
  return requested > wallet ? wallet : requested;
}

export class AlertRateLimiter {
  private readonly nextAllowed = new Map<string, number>();
  private readonly intervalMs: number;

  constructor(intervalMs: number) {
    this.intervalMs = intervalMs;
  }

  allow(memberId: string, nowMs: number): boolean {
    const next = this.nextAllowed.get(memberId) ?? 0;
    if (nowMs < next) {
      return false;
    }
    this.nextAllowed.set(memberId, nowMs + this.intervalMs);
    return true;
  }
}

function normalizeWord(word: string): string {
  return normalizeSwearText(word)
    .trim()
    .replace(/[\s._-]+/gu, "");
}

function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
