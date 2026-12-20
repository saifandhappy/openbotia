import { createHash, createHmac } from "node:crypto";

export type BalanceBucket = "wallet" | "bank";
export type EconomyScope = "per-server" | "global";
export type EconomyGame = "coinflip" | "dice";

export interface EconomyAccount {
  id: string;
  memberId: string;
  guildId?: string;
  wallet: bigint;
  bank: bigint;
}

export interface LedgerEntryInput {
  accountId: string;
  bucket: BalanceBucket;
  amount: bigint;
  reason: string;
}

export interface LedgerEntry extends LedgerEntryInput {
  id: number;
  transactionId: string;
  idempotencyKey: string;
  balanceAfter: bigint;
  createdAt: Date;
}

export interface LedgerTransaction {
  id: string;
  idempotencyKey: string;
  entries: readonly LedgerEntryInput[];
  createdAt: Date;
}

export interface EconomyLedgerRepository {
  commit(transaction: LedgerTransaction): Promise<readonly LedgerEntry[]>;
  balance(accountId: string): Promise<{ wallet: bigint; bank: bigint }>;
  entries(accountId: string, limit?: number): Promise<readonly LedgerEntry[]>;
}

export interface EconomyPolicy {
  realWorldValue: false;
  scope: EconomyScope;
  policyReviewApproved: boolean;
  gamesEnabled: boolean;
  robEnabled: boolean;
  maxStake: bigint;
  maxDailyTransfer: bigint;
}

export interface PlayerProtection {
  optedOut: boolean;
  selfExcludedUntil?: Date;
  dailyLossLimit?: bigint;
  lossToday: bigint;
  frozen: boolean;
}

export interface FairnessInput {
  betId: string;
  serverSeed: string;
  clientSeed: string;
  nonce: number;
  serverSeedHash: string;
}

export interface FairnessProof {
  betId: string;
  clientSeed: string;
  nonce: number;
  serverSeedHash: string;
}

export interface GameResult {
  betId: string;
  game: EconomyGame;
  stake: bigint;
  won: boolean;
  grossPayout: bigint;
  randomValue: number;
  expectedReturnBasisPoints: number;
  proof: FairnessProof;
  choice?: "heads" | "tails";
  target?: number;
}

export interface ShopItem {
  id: string;
  price: bigint;
  stock?: number;
  maxPerMember: number;
}
const SYSTEM_ACCOUNT_ID = "economy:system";

export const DEFAULT_ECONOMY_POLICY: EconomyPolicy = {
  realWorldValue: false,
  scope: "per-server",
  policyReviewApproved: false,
  gamesEnabled: false,
  robEnabled: false,
  maxStake: 1_000_000n,
  maxDailyTransfer: 100_000n,
};

export function economyGamesAvailable(policy: EconomyPolicy): boolean {
  return policy.policyReviewApproved && policy.gamesEnabled && policy.realWorldValue === false;
}

export function accountKey(
  botId: string,
  scope: EconomyScope,
  memberId: string,
  guildId?: string,
): string {
  if (scope === "per-server" && !guildId) {
    throw new Error("Per-server economy accounts require a guild id.");
  }
  return `${botId}:${scope === "per-server" ? guildId : "global"}:${memberId}`;
}

export class InMemoryEconomyLedger implements EconomyLedgerRepository {
  private readonly entriesByAccount = new Map<string, LedgerEntry[]>();
  private readonly allEntries: LedgerEntry[] = [];
  private readonly committedKeys = new Map<string, readonly LedgerEntry[]>();
  private lock: Promise<void> = Promise.resolve();
  private nextId = 1;

  async commit(transaction: LedgerTransaction): Promise<readonly LedgerEntry[]> {
    const previous = this.lock;
    let release: (() => void) | undefined;
    this.lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      const duplicate = this.committedKeys.get(transaction.idempotencyKey);
      if (duplicate) {
        return duplicate.map(cloneEntry);
      }
      validateTransaction(transaction);
      const balances = new Map<string, { wallet: bigint; bank: bigint }>();
      const affected = new Set(transaction.entries.map((entry) => entry.accountId));
      for (const accountId of affected) {
        balances.set(accountId, this.balanceFromMemory(accountId));
      }
      const applied: LedgerEntry[] = [];
      for (const input of transaction.entries) {
        const balance = balances.get(input.accountId)!;
        balance[input.bucket] += input.amount;
        if (input.accountId !== SYSTEM_ACCOUNT_ID && (balance.wallet < 0n || balance.bank < 0n)) {
          throw new Error(`Account ${input.accountId} would have a negative balance.`);
        }
        const entry: LedgerEntry = {
          ...input,
          id: this.nextId++,
          transactionId: transaction.id,
          idempotencyKey: transaction.idempotencyKey,
          balanceAfter: balance[input.bucket],
          createdAt: new Date(transaction.createdAt),
        };
        applied.push(entry);
      }
      for (const entry of applied) {
        const accountEntries = this.entriesByAccount.get(entry.accountId) ?? [];
        this.entriesByAccount.set(entry.accountId, [...accountEntries, entry]);
        this.allEntries.push(entry);
      }
      const committed = applied.map(cloneEntry);
      this.committedKeys.set(transaction.idempotencyKey, committed);
      return committed;
    } finally {
      release?.();
    }
  }

  async balance(accountId: string): Promise<{ wallet: bigint; bank: bigint }> {
    return this.balanceFromMemory(accountId);
  }

  async entries(accountId: string, limit = 100): Promise<readonly LedgerEntry[]> {
    return [...(this.entriesByAccount.get(accountId) ?? [])]
      .slice(-Math.max(0, limit))
      .map(cloneEntry);
  }

  async totals(): Promise<{ wallet: bigint; bank: bigint; ledgerSum: bigint }> {
    const wallet = this.allEntries
      .filter((entry) => entry.bucket === "wallet")
      .reduce((sum, entry) => sum + entry.amount, 0n);
    const bank = this.allEntries
      .filter((entry) => entry.bucket === "bank")
      .reduce((sum, entry) => sum + entry.amount, 0n);
    return { wallet, bank, ledgerSum: wallet + bank };
  }

  private balanceFromMemory(accountId: string): { wallet: bigint; bank: bigint } {
    const entries = this.entriesByAccount.get(accountId) ?? [];
    return {
      wallet: entries
        .filter((entry) => entry.bucket === "wallet")
        .reduce((sum, entry) => sum + entry.amount, 0n),
      bank: entries
        .filter((entry) => entry.bucket === "bank")
        .reduce((sum, entry) => sum + entry.amount, 0n),
    };
  }
}

export function validateTransaction(transaction: LedgerTransaction): void {
  if (transaction.entries.length < 2) {
    throw new Error("A ledger transaction requires at least two balanced entries.");
  }
  if (transaction.entries.reduce((sum, entry) => sum + entry.amount, 0n) !== 0n) {
    throw new Error("Ledger entries must balance exactly.");
  }
  if (transaction.entries.some((entry) => entry.amount === 0n || entry.reason.trim() === "")) {
    throw new Error("Ledger entries need a non-zero amount and a reason.");
  }
}

export function transferTransaction(
  id: string,
  fromAccountId: string,
  toAccountId: string,
  amount: bigint,
  createdAt: Date,
): LedgerTransaction {
  assertPositiveAmount(amount);
  if (fromAccountId === toAccountId) {
    throw new Error("A transfer requires different accounts.");
  }
  return {
    id,
    idempotencyKey: `transfer:${id}`,
    createdAt: new Date(createdAt),
    entries: [
      { accountId: fromAccountId, bucket: "wallet", amount: -amount, reason: "transfer-out" },
      { accountId: toAccountId, bucket: "wallet", amount, reason: "transfer-in" },
    ],
  };
}

export function earningTransaction(
  id: string,
  accountId: string,
  amount: bigint,
  reason: string,
  createdAt: Date,
): LedgerTransaction {
  assertPositiveAmount(amount);
  return {
    id,
    idempotencyKey: `earning:${id}`,
    createdAt: new Date(createdAt),
    entries: [
      { accountId, bucket: "wallet", amount, reason },
      { accountId: SYSTEM_ACCOUNT_ID, bucket: "wallet", amount: -amount, reason: "mint" },
    ],
  };
}

export function depositTransaction(
  id: string,
  accountId: string,
  amount: bigint,
  createdAt: Date,
): LedgerTransaction {
  assertPositiveAmount(amount);
  return {
    id,
    idempotencyKey: `deposit:${id}`,
    createdAt: new Date(createdAt),
    entries: [
      { accountId, bucket: "wallet", amount: -amount, reason: "deposit" },
      { accountId, bucket: "bank", amount, reason: "deposit" },
    ],
  };
}

export function fairnessSeedHash(seed: string): string {
  return createHash("sha256").update(seed, "utf8").digest("hex");
}

export function fairInteger(input: FairnessInput, upperExclusive: number): number {
  if (input.serverSeedHash !== fairnessSeedHash(input.serverSeed)) {
    throw new Error("The server seed does not match its published hash.");
  }
  if (!Number.isInteger(upperExclusive) || upperExclusive <= 0 || upperExclusive > 1_000_000) {
    throw new Error("The fairness bound is invalid.");
  }
  let attempt = 0;
  const limit = 0x1_0000_0000n;
  const bound = BigInt(upperExclusive);
  const cutoff = limit - (limit % bound);
  while (attempt < 100) {
    const digest = createHmac("sha256", input.serverSeed)
      .update(`${input.clientSeed}:${input.nonce}:${input.betId}:${attempt}`)
      .digest();
    const candidate = BigInt(`0x${digest.subarray(0, 4).toString("hex")}`);
    if (candidate < cutoff) {
      return Number(candidate % bound);
    }
    attempt += 1;
  }
  throw new Error("Unable to derive a uniform fair outcome.");
}

export function resolveFairGame(
  input: FairnessInput & {
    game: EconomyGame;
    stake: bigint;
    choice?: "heads" | "tails";
    target?: number;
  },
): GameResult {
  assertPositiveAmount(input.stake);
  let won: boolean;
  let randomValue: number;
  let grossPayout: bigint;
  let expectedReturnBasisPoints: number;
  if (input.game === "coinflip") {
    if (input.choice === undefined) {
      throw new Error("Coinflip requires a heads or tails choice.");
    }
    randomValue = fairInteger(input, 2);
    const actual = randomValue === 0 ? "heads" : "tails";
    won = input.choice === actual;
    grossPayout = won ? (input.stake * 196n) / 100n : 0n;
    expectedReturnBasisPoints = 9_800;
  } else {
    if (input.target === undefined || input.target < 1 || input.target > 99) {
      throw new Error("Dice target must be between 1 and 99.");
    }
    randomValue = fairInteger(input, 100) + 1;
    won = randomValue <= input.target;
    grossPayout = won ? (input.stake * 9_800n) / (BigInt(input.target) * 100n) : 0n;
    expectedReturnBasisPoints = 9_800;
  }
  const result: GameResult = {
    betId: input.betId,
    game: input.game,
    stake: input.stake,
    won,
    grossPayout,
    randomValue,
    expectedReturnBasisPoints,
    proof: {
      betId: input.betId,
      clientSeed: input.clientSeed,
      nonce: input.nonce,
      serverSeedHash: input.serverSeedHash,
    },
  };
  if (input.choice !== undefined) {
    result.choice = input.choice;
  }
  if (input.target !== undefined) {
    result.target = input.target;
  }
  return result;
}

export function verifyFairGame(result: GameResult, revealedServerSeed: string): boolean {
  const input: FairnessInput & {
    game: EconomyGame;
    stake: bigint;
    choice?: "heads" | "tails";
    target?: number;
  } = {
    betId: result.betId,
    serverSeed: revealedServerSeed,
    clientSeed: result.proof.clientSeed,
    nonce: result.proof.nonce,
    serverSeedHash: result.proof.serverSeedHash,
    game: result.game,
    stake: result.stake,
  };
  if (result.choice !== undefined) {
    input.choice = result.choice;
  }
  if (result.target !== undefined) {
    input.target = result.target;
  }
  const reproduced = resolveFairGame(input);
  return (
    reproduced.won === result.won &&
    reproduced.randomValue === result.randomValue &&
    reproduced.grossPayout === result.grossPayout
  );
}

export function canPlaceBet(
  policy: EconomyPolicy,
  protection: PlayerProtection,
  stake: bigint,
  now: Date,
): { allowed: boolean; reason?: string } {
  if (!economyGamesAvailable(policy)) {
    return { allowed: false, reason: "Economy games require an approved policy switch." };
  }
  if (protection.optedOut || protection.frozen) {
    return { allowed: false, reason: "This account is opted out or frozen." };
  }
  if (protection.selfExcludedUntil && protection.selfExcludedUntil > now) {
    return { allowed: false, reason: "The member's self-exclusion is active." };
  }
  assertPositiveAmount(stake);
  if (stake > policy.maxStake) {
    return { allowed: false, reason: "The stake exceeds the configured maximum." };
  }
  if (
    protection.dailyLossLimit !== undefined &&
    protection.lossToday + stake > protection.dailyLossLimit
  ) {
    return { allowed: false, reason: "The personal daily loss limit would be exceeded." };
  }
  return { allowed: true };
}

export class LimitedStockShop {
  private readonly items = new Map<string, ShopItem>();
  private readonly owned = new Map<string, number>();
  private lock: Promise<void> = Promise.resolve();

  constructor(items: readonly ShopItem[]) {
    for (const item of items) {
      this.items.set(item.id, { ...item });
    }
  }

  async purchase(itemId: string, memberId: string, quantity: number): Promise<ShopItem> {
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new Error("Quantity must be a positive integer.");
    }
    const prior = this.lock;
    let release: (() => void) | undefined;
    this.lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prior;
    try {
      const item = this.items.get(itemId);
      if (!item) {
        throw new Error("Shop item does not exist.");
      }
      const ownedKey = `${memberId}:${itemId}`;
      const owned = this.owned.get(ownedKey) ?? 0;
      if (owned + quantity > item.maxPerMember) {
        throw new Error("The per-member item limit would be exceeded.");
      }
      if (item.stock !== undefined && item.stock < quantity) {
        throw new Error("The item is out of stock.");
      }
      this.owned.set(ownedKey, owned + quantity);
      if (item.stock !== undefined) {
        item.stock -= quantity;
      }
      return { ...item };
    } finally {
      release?.();
    }
  }
}

export function selfExclude(
  protection: PlayerProtection,
  durationMs: number,
  now: Date,
): PlayerProtection {
  if (!Number.isInteger(durationMs) || durationMs < 60_000) {
    throw new Error("Self-exclusion must last at least one minute.");
  }
  const requested = new Date(now.getTime() + durationMs);
  const until =
    protection.selfExcludedUntil && protection.selfExcludedUntil > requested
      ? new Date(protection.selfExcludedUntil)
      : requested;
  return { ...protection, selfExcludedUntil: until };
}

function assertPositiveAmount(amount: bigint): void {
  if (amount <= 0n || amount > 9_223_372_036_854_775_807n) {
    throw new Error("Economy amounts must be positive 64-bit integers.");
  }
}

function cloneEntry(entry: LedgerEntry): LedgerEntry {
  return { ...entry, createdAt: new Date(entry.createdAt) };
}
