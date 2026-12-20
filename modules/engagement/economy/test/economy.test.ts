import { describe, expect, it } from "vitest";

import {
  DEFAULT_ECONOMY_POLICY,
  InMemoryEconomyLedger,
  LimitedStockShop,
  type LedgerTransaction,
  canPlaceBet,
  depositTransaction,
  fairnessSeedHash,
  resolveFairGame,
  selfExclude,
  transferTransaction,
  validateTransaction,
  verifyFairGame,
} from "../src/index.js";

describe("economy ledger", () => {
  it("balances concurrent transfers without double spending", async () => {
    const ledger = new InMemoryEconomyLedger();
    await ledger.commit({
      id: "mint",
      idempotencyKey: "mint",
      createdAt: new Date(0),
      entries: [
        { accountId: "a", bucket: "wallet", amount: 100n, reason: "seed" },
        { accountId: "economy:system", bucket: "wallet", amount: -100n, reason: "mint" },
      ],
    });
    await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) =>
        ledger.commit(transferTransaction(`t-${index}`, "a", "b", 10n, new Date(index))),
      ),
    );
    expect(await ledger.balance("a")).toEqual({ wallet: 0n, bank: 0n });
    expect(await ledger.balance("b")).toEqual({ wallet: 100n, bank: 0n });
    expect((await ledger.totals()).ledgerSum).toBe(0n);
  });

  it("is idempotent and keeps wallet and bank moves atomic", async () => {
    const ledger = new InMemoryEconomyLedger();
    const mint: LedgerTransaction = {
      id: "mint",
      idempotencyKey: "mint",
      createdAt: new Date(0),
      entries: [
        { accountId: "a", bucket: "wallet", amount: 100n, reason: "seed" },
        { accountId: "economy:system", bucket: "wallet", amount: -100n, reason: "mint" },
      ],
    };
    await ledger.commit(mint);
    await ledger.commit(mint);
    expect((await ledger.balance("a")).wallet).toBe(100n);
    const deposit = depositTransaction("deposit", "a", 30n, new Date(1));
    expect(() => validateTransaction(deposit)).not.toThrow();
    await ledger.commit(deposit);
    expect(await ledger.balance("a")).toEqual({ wallet: 70n, bank: 30n });
  });

  it("reproduces fair results and defaults sensitive games off", () => {
    const seed = "secret server seed";
    const input = {
      betId: "bet",
      serverSeed: seed,
      serverSeedHash: fairnessSeedHash(seed),
      clientSeed: "client",
      nonce: 4,
      game: "coinflip" as const,
      choice: "heads" as const,
      stake: 100n,
    };
    const result = resolveFairGame(input);
    expect(result).toEqual(resolveFairGame(input));
    expect(JSON.stringify(result.proof)).not.toContain(seed);
    expect(verifyFairGame(result, seed)).toBe(true);
    expect(() =>
      canPlaceBet(
        DEFAULT_ECONOMY_POLICY,
        {
          optedOut: false,
          lossToday: 0n,
          frozen: false,
        },
        10n,
        new Date(0),
      ),
    ).not.toThrow();
    expect(
      canPlaceBet(
        DEFAULT_ECONOMY_POLICY,
        {
          optedOut: false,
          lossToday: 0n,
          frozen: false,
        },
        10n,
        new Date(0),
      ).allowed,
    ).toBe(false);
  });

  it("never oversells limited stock and never shortens self-exclusion", async () => {
    const shop = new LimitedStockShop([{ id: "item", price: 10n, stock: 2, maxPerMember: 2 }]);
    const results = await Promise.allSettled([
      shop.purchase("item", "a", 1),
      shop.purchase("item", "b", 1),
      shop.purchase("item", "c", 1),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    const long = selfExclude(
      {
        optedOut: false,
        lossToday: 0n,
        frozen: false,
        selfExcludedUntil: new Date(10 * 60_000),
      },
      60_000,
      new Date(0),
    );
    expect(long.selfExcludedUntil?.getTime()).toBe(10 * 60_000);
  });
});
