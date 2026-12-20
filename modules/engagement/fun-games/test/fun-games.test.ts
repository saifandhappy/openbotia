import { describe, expect, it } from "vitest";

import {
  ChannelGameCoordinator,
  acceptProposal,
  blackTeaTurn,
  createProposal,
  moveTicTacToe,
  recordInteraction,
  rpsWinner,
  stableScore,
  startTicTacToe,
  validateParentLink,
  validatePartnerLink,
} from "../src/index.js";

describe("fun and games", () => {
  it("plays tic-tac-toe deterministically and refuses a second game per channel", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const original = startTicTacToe("game", "channel", ["a", "b"], now);
    const moves = [
      ["a", 0],
      ["b", 3],
      ["a", 1],
      ["b", 4],
      ["a", 2],
    ] as const;
    let game = original;
    for (const [member, cell] of moves) {
      game = moveTicTacToe(game, member, cell, now);
    }
    expect(game.status).toBe("finished");
    expect(game.winner).toBe("a");

    const coordinator = new ChannelGameCoordinator();
    coordinator.start(original);
    expect(() => coordinator.start({ ...original, id: "second" })).toThrow(/already running/);
  });

  it("implements RPS, stable pair scores, blocks, and expiring consent", () => {
    expect(rpsWinner("rock", "scissors")).toBe("left");
    expect(rpsWinner("paper", "scissors")).toBe("right");
    expect(stableScore("a", "b", "2026-01-01")).toBe(stableScore("b", "a", "2026-01-01"));
    const interaction = recordInteraction(
      {
        botId: "bot",
        guildId: "guild",
        actorId: "actor",
        targetId: "target",
        action: "hug",
      },
      { memberId: "target", privacy: "public", blockedMemberIds: ["actor"] },
    );
    expect(interaction).toBeUndefined();

    const proposal = createProposal(
      "proposal",
      "marriage",
      "a",
      "b",
      new Date("2026-01-01T00:00:00.000Z"),
    );
    expect(() => acceptProposal(proposal, "b", new Date("2026-01-01T00:11:00.000Z"))).toThrow(
      /expired/,
    );
  });

  it("rejects family cycles and validates BlackTea against a configured word list", async () => {
    expect(
      validateParentLink(
        [
          { parentId: "a", childId: "b" },
          { parentId: "b", childId: "c" },
        ],
        "c",
        "a",
        10,
      ).accepted,
    ).toBe(false);
    expect(validatePartnerLink([{ leftId: "a", rightId: "b" }], "b", "c").accepted).toBe(false);

    const turn = await blackTeaTurn(
      {
        players: ["a", "b"],
        activePlayer: "a",
        letters: "cat",
        lives: { a: 1, b: 1 },
        usedWords: [],
      },
      "a",
      "catapult",
      "en",
      {
        descriptor: {
          name: "test",
          kind: "word-list",
          terms: "operator-library",
          licence: "test",
        },
        has: async (_language, word) => word === "catapult",
      },
    );
    expect(turn.accepted).toBe(true);
    expect(turn.state.activePlayer).toBe("b");
  });
});
