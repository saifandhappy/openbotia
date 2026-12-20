import { describe, expect, it } from "vitest";

import {
  AntinukeWindow,
  PanicStateMachine,
  acceptAntinukeConfirmation,
  decideWebhookMessage,
  evaluateAntinukeEvent,
  validateAntinukePolicy,
} from "../src/index.js";
import type { AntinukeEvent, AntinukePolicy, PanicSnapshot } from "../src/index.js";

const policy: AntinukePolicy = {
  module: "channel_delete",
  enabled: true,
  threshold: 2,
  windowMs: 60_000,
  punishment: "strip",
};

function event(overrides: Partial<AntinukeEvent> = {}): AntinukeEvent {
  return {
    id: "event-1",
    actorId: "actor",
    module: "channel_delete",
    occurredAt: 1_000,
    ownerId: "owner",
    ownerActed: false,
    actorIsBotAction: false,
    ...overrides,
  };
}

function snapshot(): PanicSnapshot {
  return {
    id: "snap-1",
    guildId: "guild",
    createdAt: "2026-01-01T00:00:00.000Z",
    persisted: true,
    roles: [{ roleId: "10", permissions: "8", position: 2 }],
    channels: [
      {
        channelId: "20",
        categoryId: "30",
        sendPermissionState: { everyone: true, member: null },
      },
    ],
    guildSafety: { invitesPaused: false, directMessagesPaused: false },
  };
}

describe("antinuke decisions", () => {
  it("counts a sliding window and only emits a gated punishment at the threshold", () => {
    const window = new AntinukeWindow();
    const actor = {
      whitelistedMemberIds: new Set<string>(),
      trustedMemberIds: new Set(["actor"]),
    };

    expect(evaluateAntinukeEvent(event(), policy, actor, window)).toEqual({
      kind: "observing",
      count: 1,
    });
    const decision = evaluateAntinukeEvent(
      event({ id: "event-2", occurredAt: 2_000 }),
      policy,
      actor,
      window,
    );
    expect(decision.kind).toBe("punish");
    if (decision.kind !== "punish") throw new Error("expected punishment");
    expect(decision.plan.guard.confirmationRequired).toBe(true);
    expect(decision.plan.guard.reversible).toBe(true);
    expect(() => acceptAntinukeConfirmation(decision.plan, "confirm:wrong")).toThrow(
      /exact plan token/,
    );
    expect(acceptAntinukeConfirmation(decision.plan, decision.plan.guard.confirmation)).toBe(
      decision.plan,
    );
    expect(
      evaluateAntinukeEvent(event({ id: "event-2", occurredAt: 2_000 }), policy, actor, window),
    ).toEqual({ kind: "observing", count: 2 });
  });

  it("never counts the owner or a whitelist entry", () => {
    const window = new AntinukeWindow();
    expect(
      evaluateAntinukeEvent(
        event({ actorId: "owner" }),
        policy,
        { whitelistedMemberIds: new Set(), trustedMemberIds: new Set() },
        window,
      ),
    ).toEqual({ kind: "ignored", reason: "owner" });
    expect(
      evaluateAntinukeEvent(
        event(),
        policy,
        { whitelistedMemberIds: new Set(["actor"]), trustedMemberIds: new Set() },
        window,
      ),
    ).toEqual({ kind: "ignored", reason: "whitelisted" });
  });

  it("rejects out-of-bounds thresholds and expires old evidence", () => {
    expect(validateAntinukePolicy({ ...policy, threshold: 101, windowMs: 9_999 })).toHaveLength(2);
    const window = new AntinukeWindow();
    evaluateAntinukeEvent(
      event(),
      policy,
      { whitelistedMemberIds: new Set(), trustedMemberIds: new Set() },
      window,
    );
    expect(
      evaluateAntinukeEvent(
        event({ id: "late", occurredAt: 61_001 }),
        policy,
        { whitelistedMemberIds: new Set(), trustedMemberIds: new Set() },
        window,
      ),
    ).toEqual({ kind: "observing", count: 1 });
  });

  it("blocks hostile webhook content but trusts allowed hooks", () => {
    expect(
      decideWebhookMessage({
        webhookId: "hook",
        allowedWebhookIds: new Set(),
        content: "go here https://example.test <@everyone>",
        removeUntrusted: true,
      }),
    ).toMatchObject({
      kind: "block",
      reason: "mention",
      deleteMessage: true,
      removeWebhook: true,
      actions: [
        expect.objectContaining({ kind: "delete_message" }),
        expect.objectContaining({ kind: "remove_webhook" }),
      ],
    });
    expect(
      decideWebhookMessage({
        webhookId: "hook",
        allowedWebhookIds: new Set(["hook"]),
        content: "https://example.test @everyone",
        removeUntrusted: true,
      }),
    ).toEqual({ kind: "allow" });
  });
});

describe("panic state machine", () => {
  it("requires a persisted snapshot, confirmation, and resumable restore", () => {
    const machine = new PanicStateMachine();
    const activation = machine.planActivation({
      snapshot: snapshot(),
      reason: "suspected compromise",
      actorId: "trusted",
    });
    expect(machine.state.phase).toBe("activation_planned");
    expect(() => machine.confirmActivation(activation.id, "confirm:wrong")).toThrow();
    machine.confirmActivation(activation.id, activation.guard.confirmation);
    expect(machine.state.phase).toBe("active");

    const restore = machine.planRestore("owner");
    machine.confirmRestore(restore.id, restore.guard.confirmation);
    machine.markRestoreFailed(restore.id);
    expect(machine.state.phase).toBe("restore_planned");
    machine.confirmRestore(restore.id, restore.guard.confirmation);
    machine.completeRestore(restore.id);
    expect(machine.state.phase).toBe("inactive");
  });

  it("rejects activation when the snapshot was not persisted", () => {
    const machine = new PanicStateMachine();
    const unpersisted = { ...snapshot(), persisted: false } as unknown as PanicSnapshot;
    expect(() =>
      machine.planActivation({
        snapshot: unpersisted,
        reason: "test",
        actorId: "owner",
      }),
    ).toThrow(/persisted/);
  });
});
