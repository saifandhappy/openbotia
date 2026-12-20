import { describe, expect, it } from "vitest";

import { DEFAULT_VOICE_CONFIGURATION, MemoryVoiceStore, VoiceMasterService } from "../src/index.js";
import type {
  TemporaryVoiceChannel,
  VoiceControlAction,
  VoiceDiscordAdapter,
  VoiceHub,
} from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Discord implements VoiceDiscordAdapter {
  channels = new Map<string, { members: string[]; count?: number }>();
  staff = new Set<string>();
  actions: Array<{ channelId: string; action: VoiceControlAction }> = [];
  deletes: string[] = [];
  moved: Array<{ memberId: string; channelId: string }> = [];

  async categorySnapshot() {
    return { exists: true, memberIds: [], categoryChannelCount: 0 };
  }
  async channelSnapshot(_target: unknown, channelId: string) {
    const channel = this.channels.get(channelId);
    return {
      exists: channel !== undefined,
      memberIds: channel?.members ?? [],
      categoryChannelCount: channel?.count ?? 0,
    };
  }
  async createChannel(_target: unknown, _hub: VoiceHub, state: TemporaryVoiceChannel) {
    const channelId = `voice-${state.hubId}-${state.ownerId}`;
    this.channels.set(channelId, { members: [] });
    return channelId;
  }
  async moveMember(_target: unknown, memberId: string, channelId: string) {
    this.moved.push({ memberId, channelId });
    const channel = this.channels.get(channelId) ?? { members: [] };
    channel.members.push(memberId);
    this.channels.set(channelId, channel);
  }
  async setJoinRole() {
    return;
  }
  async apply(_target: unknown, channel: TemporaryVoiceChannel, action: VoiceControlAction) {
    this.actions.push({ channelId: channel.channelId, action });
  }
  async hasManageChannels(_target: unknown, memberId: string) {
    return this.staff.has(memberId);
  }
  async isStaff(_target: unknown, memberId: string) {
    return this.staff.has(memberId);
  }
  async deleteChannel(_target: unknown, channelId: string) {
    this.channels.delete(channelId);
    this.deletes.push(channelId);
  }
  async memberDisplayName(_target: unknown, memberId: string) {
    return memberId;
  }
}

function makeService() {
  const discord = new Discord();
  const store = new MemoryVoiceStore();
  const service = new VoiceMasterService(
    store,
    { read: async () => ({ ...DEFAULT_VOICE_CONFIGURATION }) },
    {
      maximumHubs: async () => 4,
      customInterfaceEnabled: async () => true,
    },
    discord,
  );
  return { discord, store, service };
}

describe("VoiceMaster service", () => {
  it("creates, moves and owner-locks a temporary channel", async () => {
    const { discord, service } = makeService();
    const hub = await service.addHub(target, "Hangout", "hub", "category");
    const channel = await service.joinHub(target, "owner", hub.voiceChannelId);

    expect(discord.moved.at(-1)).toEqual({
      memberId: "owner",
      channelId: channel.channelId,
    });
    await expect(
      service.control(target, "other", channel.channelId, { type: "lock" }),
    ).rejects.toThrow("owner");
    await service.control(target, "owner", channel.channelId, { type: "lock" });
    expect(discord.actions.at(-1)?.action.type).toBe("lock");
  });

  it("allows a remaining member to claim and deletes after the empty grace", async () => {
    const { discord, store, service } = makeService();
    const hub = await service.addHub(target, "Hangout", "hub", null);
    const channel = await service.joinHub(target, "owner", hub.voiceChannelId);
    discord.channels.set(channel.channelId, { members: ["visitor"] });

    const claimed = await service.claim(target, "visitor", channel.channelId);
    expect(claimed.ownerId).toBe("visitor");

    discord.channels.set(channel.channelId, { members: [] });
    await service.observeChannel(target, channel.channelId, new Date("2026-01-01T00:00:00Z"));
    await service.cleanup(target, new Date("2026-01-01T00:00:06Z"));
    expect(discord.deletes).toEqual([channel.channelId]);
    await expect(store.channel(target, channel.channelId)).resolves.toBeUndefined();
  });
});
