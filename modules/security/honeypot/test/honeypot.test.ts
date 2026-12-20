import { describe, expect, it } from "vitest";

import {
  HoneypotIncidentStateMachine,
  MessageBurstTracker,
  acceptHoneypotActions,
  evaluateHoneypotMessage,
  messageSignature,
} from "../src/index.js";
import type { HoneypotConfiguration, HoneypotMessage } from "../src/index.js";

const configuration: HoneypotConfiguration = {
  decoyChannelIds: new Set(["trap"]),
  exemptRoleIds: new Set(),
  exemptMemberIds: new Set(),
  action: "softban",
  purgeWindowMs: 86_400_000,
  burstDetection: false,
};

const message: HoneypotMessage = {
  id: "message",
  channelId: "trap",
  authorId: "offender",
  authorRoleIds: ["member"],
  content: "free crypto giveaway",
  attachmentUrls: ["https://example.test/file"],
  createdAt: 1_000,
  authorIsBot: false,
  authorIsOwner: false,
  authorIsAdministrator: false,
  authorTopRolePosition: 2,
  botTopRolePosition: 5,
};

describe("honeypot policy", () => {
  it("captures the incident and produces separately reversible confirmed actions", () => {
    const result = evaluateHoneypotMessage(message, configuration);
    expect(result.kind).toBe("incident");
    if (result.kind !== "incident") throw new Error("expected incident");
    expect(result.actions.map((action) => action.kind)).toEqual([
      "delete_message",
      "punish_member",
      "purge_messages",
    ]);
    expect(result.actions.every((action) => action.guard.reversible)).toBe(true);
    const confirmations = Object.fromEntries(
      result.actions.map((action) => [action.id, action.guard.confirmation]),
    );
    expect(acceptHoneypotActions(result.actions, confirmations)).toHaveLength(3);
    expect(() => acceptHoneypotActions(result.actions, {})).toThrow(/exact confirmation/);
  });

  it("ignores owner, administrators, bots, and exempt subjects", () => {
    expect(
      evaluateHoneypotMessage({ ...message, authorIsOwner: true }, configuration),
    ).toMatchObject({
      kind: "ignore",
      reason: "owner",
      cleanup: [expect.objectContaining({ guard: expect.objectContaining({ reversible: true }) })],
    });
    expect(
      evaluateHoneypotMessage(message, {
        ...configuration,
        exemptMemberIds: new Set(["offender"]),
      }),
    ).toMatchObject({ kind: "ignore", reason: "exempt", cleanup: expect.any(Array) });
    expect(evaluateHoneypotMessage({ ...message, authorIsBot: true }, configuration)).toMatchObject(
      {
        kind: "ignore",
        reason: "bot",
        cleanup: expect.any(Array),
      },
    );
  });

  it("logs an incident but refuses punishment when hierarchy is unsafe", () => {
    const result = evaluateHoneypotMessage({ ...message, authorTopRolePosition: 5 }, configuration);
    expect(result.kind).toBe("incident");
    if (result.kind !== "incident") throw new Error("expected incident");
    expect(result.incident.punishmentBlockedByHierarchy).toBe(true);
    expect(result.actions.map((action) => action.kind)).toEqual(["delete_message"]);
  });

  it("normalizes signatures and detects a multi-channel burst", () => {
    expect(messageSignature("  Hello   WORLD ")).toBe(messageSignature("hello world"));
    const tracker = new MessageBurstTracker(10_000, 2);
    tracker.record({ content: message.content, channelId: "one", createdAt: 1_000 });
    tracker.record({ content: message.content, channelId: "two", createdAt: 1_100 });
    expect(
      tracker.channelsForSameSignature({ content: "FREE CRYPTO GIVEAWAY", createdAt: 1_200 }),
    ).toEqual(["one", "two"]);
    expect(
      tracker.record({ content: message.content, channelId: "one", createdAt: 1_300 }).count,
    ).toBe(2);
  });
});

describe("honeypot incident state machine", () => {
  it("cannot apply or roll back an unconfirmed incident", () => {
    const result = evaluateHoneypotMessage(message, configuration);
    if (result.kind !== "incident") throw new Error("expected incident");
    const machine = new HoneypotIncidentStateMachine(result.incident);
    expect(() => machine.markApplied()).toThrow();
    machine.plan(result.actions);
    expect(() => machine.confirm({})).toThrow();
    machine.confirm(
      Object.fromEntries(result.actions.map((action) => [action.id, action.guard.confirmation])),
    );
    machine.markApplied();
    expect(() => machine.rollback("wrong")).toThrow();
    machine.rollback(`confirm-rollback:${result.incident.id}`);
    expect(machine.state.phase).toBe("rolled_back");
  });
});
