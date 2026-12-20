import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export interface VoiceTarget {
  botId: string;
  guildId: string;
}

export interface VoiceConfiguration {
  defaultName: string;
  userLimit: number | null;
  bitrateKbps: number | null;
  rememberPreferences: boolean;
  automaticTransfer: boolean;
  graceSeconds: number;
  creationCooldownSeconds: number;
}

export const DEFAULT_VOICE_CONFIGURATION: VoiceConfiguration = {
  defaultName: "{user.display_name}'s channel",
  userLimit: null,
  bitrateKbps: null,
  rememberPreferences: true,
  automaticTransfer: false,
  graceSeconds: 5,
  creationCooldownSeconds: 10,
};

export interface VoiceHub {
  id: string;
  botId: string;
  guildId: string;
  voiceChannelId: string;
  categoryId: string | null;
  name: string;
  createdAt: Date;
}

export interface TemporaryVoiceChannel {
  botId: string;
  guildId: string;
  channelId: string;
  hubId: string;
  ownerId: string;
  name: string;
  userLimit: number | null;
  bitrateKbps: number | null;
  locked: boolean;
  hidden: boolean;
  createdAt: Date;
  emptySince: Date | null;
}

export interface VoiceMemberPreference {
  name: string | null;
  userLimit: number | null;
  bitrateKbps: number | null;
  locked: boolean | null;
  hidden: boolean | null;
}

export interface VoiceStore {
  hubs(target: VoiceTarget): Promise<readonly VoiceHub[]>;
  hubByVoice(target: VoiceTarget, voiceChannelId: string): Promise<VoiceHub | undefined>;
  hub(target: VoiceTarget, id: string): Promise<VoiceHub | undefined>;
  saveHub(hub: VoiceHub): Promise<void>;
  removeHub(target: VoiceTarget, id: string): Promise<boolean>;
  channels(target: VoiceTarget): Promise<readonly TemporaryVoiceChannel[]>;
  channel(target: VoiceTarget, channelId: string): Promise<TemporaryVoiceChannel | undefined>;
  channelForOwner(target: VoiceTarget, ownerId: string): Promise<TemporaryVoiceChannel | undefined>;
  saveChannel(channel: TemporaryVoiceChannel): Promise<void>;
  removeChannel(target: VoiceTarget, channelId: string): Promise<boolean>;
  preference(target: VoiceTarget, memberId: string): Promise<VoiceMemberPreference | undefined>;
  savePreference(
    target: VoiceTarget,
    memberId: string,
    preference: VoiceMemberPreference,
  ): Promise<void>;
}

export interface VoiceConfigurationAdapter {
  read(target: VoiceTarget): Promise<VoiceConfiguration>;
}

export interface VoiceEntitlementAdapter {
  maximumHubs(target: VoiceTarget): Promise<number>;
  customInterfaceEnabled(target: VoiceTarget): Promise<boolean>;
}

export interface VoiceChannelSnapshot {
  exists: boolean;
  memberIds: readonly string[];
  categoryChannelCount: number;
}

export type VoiceControlAction =
  | { type: "lock" | "unlock" | "hide" | "reveal" | "delete" }
  | { type: "rename"; value: string }
  | { type: "limit"; value: number }
  | { type: "bitrate"; value: number }
  | { type: "permit" | "reject"; subjectId: string; subjectType: "member" | "role" }
  | { type: "status"; value: string };

export interface VoiceDiscordAdapter {
  categorySnapshot(target: VoiceTarget, categoryId: string | null): Promise<VoiceChannelSnapshot>;
  channelSnapshot(target: VoiceTarget, channelId: string): Promise<VoiceChannelSnapshot>;
  createChannel(target: VoiceTarget, hub: VoiceHub, state: TemporaryVoiceChannel): Promise<string>;
  moveMember(target: VoiceTarget, memberId: string, channelId: string): Promise<void>;
  setJoinRole(target: VoiceTarget, memberId: string, active: boolean): Promise<void>;
  apply(
    target: VoiceTarget,
    channel: TemporaryVoiceChannel,
    action: VoiceControlAction,
  ): Promise<void>;
  hasManageChannels(target: VoiceTarget, memberId: string): Promise<boolean>;
  isStaff(target: VoiceTarget, memberId: string): Promise<boolean>;
  deleteChannel(target: VoiceTarget, channelId: string): Promise<void>;
  memberDisplayName(target: VoiceTarget, memberId: string): Promise<string>;
}

export interface VoiceControlResult {
  action: VoiceControlAction;
  channel: TemporaryVoiceChannel;
}

export class MemoryVoiceStore implements VoiceStore {
  private readonly hubRecords = new Map<string, VoiceHub>();
  private readonly channelRecords = new Map<string, TemporaryVoiceChannel>();
  private readonly preferences = new Map<string, VoiceMemberPreference>();

  async hubs(target: VoiceTarget): Promise<readonly VoiceHub[]> {
    return [...this.hubRecords.values()].filter(sameTarget(target)).map(cloneHub);
  }

  async hubByVoice(target: VoiceTarget, voiceChannelId: string): Promise<VoiceHub | undefined> {
    const hub = [...this.hubRecords.values()].find(
      (candidate) =>
        candidate.botId === target.botId &&
        candidate.guildId === target.guildId &&
        candidate.voiceChannelId === voiceChannelId,
    );
    return hub ? cloneHub(hub) : undefined;
  }

  async hub(target: VoiceTarget, id: string): Promise<VoiceHub | undefined> {
    const hub = this.hubRecords.get(id);
    return hub && sameTarget(target)(hub) ? cloneHub(hub) : undefined;
  }

  async saveHub(hub: VoiceHub): Promise<void> {
    this.hubRecords.set(hub.id, cloneHub(hub));
  }

  async removeHub(target: VoiceTarget, id: string): Promise<boolean> {
    const hub = this.hubRecords.get(id);
    if (!hub || !sameTarget(target)(hub)) {
      return false;
    }
    return this.hubRecords.delete(id);
  }

  async channels(target: VoiceTarget): Promise<readonly TemporaryVoiceChannel[]> {
    return [...this.channelRecords.values()].filter(sameTarget(target)).map(cloneChannel);
  }

  async channel(
    target: VoiceTarget,
    channelId: string,
  ): Promise<TemporaryVoiceChannel | undefined> {
    const channel = this.channelRecords.get(`${targetKey(target)}:${channelId}`);
    return channel ? cloneChannel(channel) : undefined;
  }

  async channelForOwner(
    target: VoiceTarget,
    ownerId: string,
  ): Promise<TemporaryVoiceChannel | undefined> {
    const channel = [...this.channelRecords.values()].find(
      (candidate) => sameTarget(target)(candidate) && candidate.ownerId === ownerId,
    );
    return channel ? cloneChannel(channel) : undefined;
  }

  async saveChannel(channel: TemporaryVoiceChannel): Promise<void> {
    this.channelRecords.set(`${targetKey(channel)}:${channel.channelId}`, cloneChannel(channel));
  }

  async removeChannel(target: VoiceTarget, channelId: string): Promise<boolean> {
    return this.channelRecords.delete(`${targetKey(target)}:${channelId}`);
  }

  async preference(
    target: VoiceTarget,
    memberId: string,
  ): Promise<VoiceMemberPreference | undefined> {
    const preference = this.preferences.get(`${targetKey(target)}:${memberId}`);
    return preference ? structuredClone(preference) : undefined;
  }

  async savePreference(
    target: VoiceTarget,
    memberId: string,
    preference: VoiceMemberPreference,
  ): Promise<void> {
    this.preferences.set(`${targetKey(target)}:${memberId}`, structuredClone(preference));
  }
}

export class VoiceMasterService {
  private readonly store: VoiceStore;
  private readonly configuration: VoiceConfigurationAdapter;
  private readonly entitlements: VoiceEntitlementAdapter;
  private readonly discord: VoiceDiscordAdapter;
  private readonly recentCreations = new Map<string, Date>();

  constructor(
    store: VoiceStore,
    configuration: VoiceConfigurationAdapter,
    entitlements: VoiceEntitlementAdapter,
    discord: VoiceDiscordAdapter,
  ) {
    this.store = store;
    this.configuration = configuration;
    this.entitlements = entitlements;
    this.discord = discord;
  }

  async addHub(
    target: VoiceTarget,
    nameInput: string,
    voiceChannelId: string,
    categoryId: string | null,
  ): Promise<VoiceHub> {
    const name = nameInput.trim();
    if (name.length === 0 || name.length > 100) {
      throw new Error("A hub name must contain 1 to 100 characters.");
    }
    const hubs = await this.store.hubs(target);
    if (hubs.length >= (await this.entitlements.maximumHubs(target))) {
      throw new Error("This server reached its VoiceMaster hub limit.");
    }
    if (hubs.some((hub) => hub.voiceChannelId === voiceChannelId)) {
      throw new Error("That voice channel is already a hub.");
    }
    const hub: VoiceHub = {
      id: crypto.randomUUID(),
      ...target,
      voiceChannelId,
      categoryId,
      name,
      createdAt: new Date(),
    };
    await this.store.saveHub(hub);
    return cloneHub(hub);
  }

  async listHubs(target: VoiceTarget): Promise<readonly VoiceHub[]> {
    return this.store.hubs(target);
  }

  async removeHub(target: VoiceTarget, id: string): Promise<boolean> {
    const channels = (await this.store.channels(target)).filter((channel) => channel.hubId === id);
    for (const channel of channels) {
      await this.delete(target, channel.channelId);
    }
    return this.store.removeHub(target, id);
  }

  async joinHub(
    target: VoiceTarget,
    memberId: string,
    hubChannelId: string,
    now = new Date(),
  ): Promise<TemporaryVoiceChannel> {
    const hub = await this.store.hubByVoice(target, hubChannelId);
    if (!hub) {
      throw new Error("That voice channel is not a VoiceMaster hub.");
    }
    const existing = await this.store.channelForOwner(target, memberId);
    if (existing) {
      await this.discord.moveMember(target, memberId, existing.channelId);
      return existing;
    }
    const config = await this.configuration.read(target);
    const cooldownKey = `${targetKey(target)}:${memberId}`;
    const previous = this.recentCreations.get(cooldownKey);
    if (previous && now.getTime() - previous.getTime() < config.creationCooldownSeconds * 1_000) {
      throw new Error("Wait a moment before creating another temporary channel.");
    }
    const category = await this.discord.categorySnapshot(target, hub.categoryId);
    if (category.categoryChannelCount >= 50) {
      throw new Error("The destination category is full (50 channels).");
    }
    const preference = config.rememberPreferences
      ? await this.store.preference(target, memberId)
      : undefined;
    const displayName = await this.discord.memberDisplayName(target, memberId);
    const channel: TemporaryVoiceChannel = {
      ...target,
      channelId: crypto.randomUUID(),
      hubId: hub.id,
      ownerId: memberId,
      name: validateChannelName(
        preference?.name ?? config.defaultName.replaceAll("{user.display_name}", displayName),
      ),
      userLimit: preference?.userLimit ?? config.userLimit,
      bitrateKbps: preference?.bitrateKbps ?? config.bitrateKbps,
      locked: preference?.locked ?? false,
      hidden: preference?.hidden ?? false,
      createdAt: new Date(now),
      emptySince: null,
    };
    channel.channelId = await this.discord.createChannel(target, hub, channel);
    await this.store.saveChannel(channel);
    await this.discord.moveMember(target, memberId, channel.channelId);
    await this.discord.setJoinRole(target, memberId, true);
    this.recentCreations.set(cooldownKey, new Date(now));
    return cloneChannel(channel);
  }

  async control(
    target: VoiceTarget,
    actorId: string,
    channelId: string,
    action: VoiceControlAction,
  ): Promise<VoiceControlResult> {
    const channel = await this.requireChannel(target, channelId);
    const staff = await this.discord.hasManageChannels(target, actorId);
    if (channel.ownerId !== actorId && !staff) {
      throw new Error("Only this channel's owner or server staff can control it.");
    }
    if (action.type === "delete") {
      await this.delete(target, channelId);
      return { action, channel };
    }
    if (action.type === "rename") {
      channel.name = validateChannelName(action.value);
    } else if (action.type === "limit") {
      if (!Number.isInteger(action.value) || action.value < 0 || action.value > 99) {
        throw new Error("A user limit must be from 0 to 99.");
      }
      channel.userLimit = action.value || null;
    } else if (action.type === "bitrate") {
      if (!Number.isInteger(action.value) || action.value < 8 || action.value > 384) {
        throw new Error("Bitrate must be from 8 to 384 kbps.");
      }
      channel.bitrateKbps = action.value;
    } else if (action.type === "lock") {
      channel.locked = true;
    } else if (action.type === "unlock") {
      channel.locked = false;
    } else if (action.type === "hide") {
      channel.hidden = true;
    } else if (action.type === "reveal") {
      channel.hidden = false;
    } else if (action.type === "reject") {
      if (await this.discord.isStaff(target, action.subjectId)) {
        throw new Error("Staff with channel-management permission cannot be rejected.");
      }
    }
    await this.discord.apply(target, channel, action);
    await this.store.saveChannel(channel);
    await this.remember(target, channel);
    return { action, channel: cloneChannel(channel) };
  }

  async transfer(
    target: VoiceTarget,
    actorId: string,
    channelId: string,
    newOwnerId: string,
  ): Promise<TemporaryVoiceChannel> {
    const channel = await this.requireChannel(target, channelId);
    if (channel.ownerId !== actorId && !(await this.discord.hasManageChannels(target, actorId))) {
      throw new Error("Only the owner or staff can transfer this channel.");
    }
    const snapshot = await this.discord.channelSnapshot(target, channelId);
    if (!snapshot.exists || !snapshot.memberIds.includes(newOwnerId)) {
      throw new Error("The new owner must already be in the channel.");
    }
    channel.ownerId = newOwnerId;
    channel.emptySince = null;
    await this.store.saveChannel(channel);
    return cloneChannel(channel);
  }

  async claim(
    target: VoiceTarget,
    actorId: string,
    channelId: string,
  ): Promise<TemporaryVoiceChannel> {
    const channel = await this.requireChannel(target, channelId);
    const snapshot = await this.discord.channelSnapshot(target, channelId);
    if (!snapshot.exists || !snapshot.memberIds.includes(actorId)) {
      throw new Error("Join the temporary channel before claiming it.");
    }
    if (snapshot.memberIds.includes(channel.ownerId)) {
      throw new Error("The current owner is still in the channel.");
    }
    channel.ownerId = actorId;
    channel.emptySince = null;
    await this.store.saveChannel(channel);
    return cloneChannel(channel);
  }

  async observeChannel(target: VoiceTarget, channelId: string, now = new Date()): Promise<boolean> {
    const channel = await this.store.channel(target, channelId);
    if (!channel) {
      return false;
    }
    const snapshot = await this.discord.channelSnapshot(target, channelId);
    if (!snapshot.exists) {
      await this.store.removeChannel(target, channelId);
      await this.discord.setJoinRole(target, channel.ownerId, false);
      return true;
    }
    if (snapshot.memberIds.length > 0) {
      channel.emptySince = null;
    } else if (!channel.emptySince) {
      channel.emptySince = new Date(now);
    }
    await this.store.saveChannel(channel);
    return false;
  }

  async cleanup(target: VoiceTarget, now = new Date()): Promise<number> {
    const config = await this.configuration.read(target);
    let deleted = 0;
    for (const channel of await this.store.channels(target)) {
      const snapshot = await this.discord.channelSnapshot(target, channel.channelId);
      if (!snapshot.exists) {
        await this.store.removeChannel(target, channel.channelId);
        await this.discord.setJoinRole(target, channel.ownerId, false);
        continue;
      }
      if (snapshot.memberIds.length > 0) {
        if (channel.emptySince) {
          channel.emptySince = null;
          await this.store.saveChannel(channel);
        }
        continue;
      }
      const emptySince = channel.emptySince ?? new Date(now);
      if (!channel.emptySince) {
        channel.emptySince = emptySince;
        await this.store.saveChannel(channel);
      }
      if (now.getTime() - emptySince.getTime() >= config.graceSeconds * 1_000) {
        await this.delete(target, channel.channelId);
        deleted += 1;
      }
    }
    return deleted;
  }

  async delete(target: VoiceTarget, channelId: string): Promise<void> {
    const channel = await this.requireChannel(target, channelId);
    await this.discord.deleteChannel(target, channelId);
    await this.store.removeChannel(target, channelId);
    await this.discord.setJoinRole(target, channel.ownerId, false);
  }

  private async remember(target: VoiceTarget, channel: TemporaryVoiceChannel): Promise<void> {
    const config = await this.configuration.read(target);
    if (!config.rememberPreferences) {
      return;
    }
    await this.store.savePreference(target, channel.ownerId, {
      name: channel.name,
      userLimit: channel.userLimit,
      bitrateKbps: channel.bitrateKbps,
      locked: channel.locked,
      hidden: channel.hidden,
    });
  }

  private async requireChannel(
    target: VoiceTarget,
    channelId: string,
  ): Promise<TemporaryVoiceChannel> {
    const channel = await this.store.channel(target, channelId);
    if (!channel) {
      throw new Error("This channel is not managed by VoiceMaster.");
    }
    return channel;
  }
}

export function registerVoiceMasterJobs(
  coordinator: JobCoordinator,
  service: VoiceMasterService,
): void {
  coordinator.register("voicemaster.cleanup", async (job: ScheduledJob) => {
    const target = parseTarget(job.payload);
    await service.cleanup(target);
  });
}

function validateChannelName(input: string): string {
  const name = [...input.trim()]
    .filter((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code >= 0x20 && code !== 0x7f;
    })
    .join("")
    .slice(0, 100);
  if (name.length === 0) {
    throw new Error("A temporary voice channel needs a non-empty name.");
  }
  return name;
}

function parseTarget(payload: JsonObject): VoiceTarget {
  if (typeof payload["botId"] !== "string" || typeof payload["guildId"] !== "string") {
    throw new Error("VoiceMaster job payload is invalid.");
  }
  return { botId: payload["botId"], guildId: payload["guildId"] };
}

function targetKey(target: VoiceTarget): string {
  return `${target.botId}:${target.guildId}`;
}

function sameTarget<T extends VoiceTarget>(target: VoiceTarget): (candidate: T) => boolean {
  return (candidate) => candidate.botId === target.botId && candidate.guildId === target.guildId;
}

function cloneHub(hub: VoiceHub): VoiceHub {
  return { ...hub, createdAt: new Date(hub.createdAt) };
}

function cloneChannel(channel: TemporaryVoiceChannel): TemporaryVoiceChannel {
  return {
    ...channel,
    createdAt: new Date(channel.createdAt),
    emptySince: channel.emptySince ? new Date(channel.emptySince) : null,
  };
}
