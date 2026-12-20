import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  AiGateway,
  AiNotConfiguredError,
  AiPrivacyPolicy,
  AiProposalValidationError,
  MemoryAiPrivacyStore,
} from "@openbotia/ai";
import type { AiCompletion, AiProvider, AiRequest, AiStreamEvent } from "@openbotia/ai";
import type { AuditEntry, SettingsActor } from "@openbotia/core";

import { AssistantService } from "../src/index.js";
import type { AssistantSettingDefinition, AssistantSettingsBackend } from "../src/index.js";

const tenant = { botId: "bot-a", guildId: "guild-a", userId: "member-a" };
const actor: SettingsActor = { id: "member-a", kind: "assistant" };

class ProposalProvider implements AiProvider {
  readonly id = "test";
  readonly configured = true;
  extra = false;

  async complete(input: AiRequest): Promise<AiCompletion> {
    void input;
    return {
      responseId: "response",
      model: "test",
      stopReason: "tool_use",
      toolCalls: [
        {
          id: "call-1",
          name: "propose_changes",
          arguments: {
            summary: "Set the welcome channel for new members.",
            changes: [
              {
                kind: "setting",
                proposalId: "change-1",
                feature: "welcome",
                settingKey: "welcome.channel_id",
                newValue: "123456",
                explanation: "Welcome members in the requested channel.",
                ...(this.extra ? { applyImmediately: true } : {}),
              },
            ],
          },
        },
      ],
      usage: {
        inputTokens: 12,
        outputTokens: 12,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costMicros: 10,
      },
    };
  }

  async *stream(input: AiRequest): AsyncIterable<AiStreamEvent> {
    const completion = await this.complete(input);
    yield { type: "final", completion };
  }

  async countTokens(): Promise<number> {
    return 0;
  }
}

class Backend implements AssistantSettingsBackend {
  readonly writes: string[] = [];
  readonly values = new Map<string, unknown>();
  allowed = true;

  definition(key: string): AssistantSettingDefinition | undefined {
    if (key !== "welcome.channel_id") {
      return undefined;
    }
    return {
      key,
      feature: "welcome",
      schema: z.string().min(1).max(64),
      permission: "manage_server",
    };
  }

  async get(): Promise<never> {
    return "old-channel" as never;
  }

  async canWrite(): Promise<boolean> {
    return this.allowed;
  }

  async set(
    target: Parameters<AssistantSettingsBackend["set"]>[0],
    key: string,
    value: Parameters<AssistantSettingsBackend["set"]>[2],
    context: Parameters<AssistantSettingsBackend["set"]>[3],
  ): Promise<AuditEntry> {
    this.writes.push(context.source);
    this.values.set(`${target.botId}:${target.guildId}:${key}`, value);
    return {
      id: crypto.randomUUID(),
      botId: target.botId,
      guildId: target.guildId,
      settingKey: key,
      oldValue: "old-channel",
      newValue: value,
      actorId: context.actor.id,
      actorKind: context.actor.kind,
      source: context.source,
      createdAt: new Date().toISOString(),
      ...(context.batchId === undefined ? {} : { batchId: context.batchId }),
    };
  }
}

async function gateway(provider?: AiProvider): Promise<AiGateway> {
  const privacy = new AiPrivacyPolicy(new MemoryAiPrivacyStore());
  await privacy.setServerFeature(tenant, "assistant", true);
  return provider === undefined ? new AiGateway({ privacy }) : new AiGateway({ provider, privacy });
}

describe("assistant proposal loop", () => {
  it("validates a proposal but writes nothing until a separate confirmation", async () => {
    const backend = new Backend();
    const service = new AssistantService({
      gateway: await gateway(new ProposalProvider()),
      settings: backend,
    });

    const result = await service.propose(
      tenant,
      actor,
      "Set the welcome channel to #lobby.",
      "channels: lobby=123456",
    );
    expect(result.state).toBe("proposal");
    expect(backend.writes).toHaveLength(0);

    if (result.state === "proposal") {
      const audit = await service.confirm(tenant, actor, result.proposal.id, ["change-1"]);
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ source: "assistant", actorId: "member-a" });
    }
  });

  it("rejects strict-schema violations and checks the person's permissions", async () => {
    const provider = new ProposalProvider();
    provider.extra = true;
    await expect(
      new AssistantService({
        gateway: await gateway(provider),
        settings: new Backend(),
      }).propose(tenant, actor, "Set welcome.", "channel lobby"),
    ).rejects.toBeInstanceOf(AiProposalValidationError);

    const backend = new Backend();
    backend.allowed = false;
    const canWrite = vi.spyOn(backend, "canWrite");
    await expect(
      new AssistantService({
        gateway: await gateway(new ProposalProvider()),
        settings: backend,
      }).propose(tenant, actor, "Set welcome.", "channel lobby"),
    ).rejects.toThrow("cannot change");
    expect(canWrite).toHaveBeenCalledOnce();
  });

  it("fails explicitly when an AI provider is absent", async () => {
    const service = new AssistantService({
      gateway: await gateway(),
      settings: new Backend(),
    });

    await expect(
      service.propose(tenant, actor, "Set welcome.", "channel lobby"),
    ).rejects.toBeInstanceOf(AiNotConfiguredError);
  });

  it("requires a second explicit confirmation for high-risk setup requests", async () => {
    const service = new AssistantService({
      gateway: await gateway(new ProposalProvider()),
      settings: new Backend(),
    });
    const proposal = await service.propose(
      tenant,
      actor,
      "Turn off the antinuke protection module.",
      "security: antinuke enabled",
    );
    expect(proposal.state).toBe("proposal");

    if (proposal.state === "proposal") {
      await expect(
        service.confirm(tenant, actor, proposal.proposal.id, ["change-1"]),
      ).rejects.toThrow("second explicit confirmation");
      await expect(
        service.confirm(tenant, actor, proposal.proposal.id, ["change-1"], true),
      ).resolves.toHaveLength(1);
    }
  });
});
