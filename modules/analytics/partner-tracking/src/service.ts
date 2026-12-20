export interface InviteResolver {
  readonly descriptor: {
    name: string;
    kind: "discord-invite";
    terms: "official-api";
    requirements: readonly ["discord_bot_token"];
    rateLimitPerMinute: number;
  };
  configured(): boolean;
  resolve(code: string): Promise<InvitePreview | undefined>;
}

export interface InvitePreview {
  code: string;
  guildId: string;
  guildName: string;
  memberCount?: number;
}

export interface PartnershipRecord {
  id: string;
  botId: string;
  guildId: string;
  managerId: string;
  messageId: string;
  partnerGuildId?: string;
  partnerName?: string;
  inviteCode: string;
  verified: boolean;
  rewardedXp: number;
  recordedAt: Date;
  removedAt?: Date;
  validationReason?: string;
}

export interface RewardPort {
  grantXp(memberId: string, amount: number, reason: string): Promise<void>;
  revokeXp(memberId: string, amount: number, reason: string): Promise<void>;
  reconcileRoles(memberId: string, partnershipCount: number): Promise<void>;
}

export interface PartnershipPolicy {
  ownGuildId: string;
  managerRoleIds: readonly string[];
  partnerChannelIds: readonly string[];
  cooldownMs: number;
  minimumPartnerSize?: number;
  xpPerPartnership: number;
  reversalWindowMs: number;
}
const INVITE_PATTERN = /(?:discord(?:app)?\.com\/invite\/|discord\.gg\/)([a-z0-9-]{2,32})/giu;

export function extractDiscordInvites(text: string): readonly string[] {
  return [...text.matchAll(INVITE_PATTERN)].map((match) => match[1]!.toLocaleLowerCase());
}

export async function evaluatePartnership(
  input: {
    id: string;
    botId: string;
    guildId: string;
    channelId: string;
    managerId: string;
    managerRoleIds: readonly string[];
    messageId: string;
    text: string;
    recordedAt: Date;
  },
  policy: PartnershipPolicy,
  recent: readonly PartnershipRecord[],
  resolver: InviteResolver | undefined,
): Promise<{ record: PartnershipRecord; reward: boolean; reason?: string }> {
  if (
    !policy.partnerChannelIds.includes(input.channelId) ||
    !policy.managerRoleIds.some((role) => input.managerRoleIds.includes(role))
  ) {
    return {
      record: unverifiedRecord(input, "none", "not-eligible"),
      reward: false,
      reason: "The message or author is not in a configured partner-manager scope.",
    };
  }
  const inviteCode = extractDiscordInvites(input.text)[0];
  if (!inviteCode) {
    return {
      record: unverifiedRecord(input, "none", "no-invite"),
      reward: false,
      reason: "No Discord invite was found.",
    };
  }
  if (!resolver?.configured()) {
    return {
      record: unverifiedRecord(input, inviteCode, "not-configured"),
      reward: false,
      reason: "Invite resolution is not configured.",
    };
  }
  const preview = await resolver.resolve(inviteCode);
  if (!preview) {
    return {
      record: unverifiedRecord(input, inviteCode, "unverified"),
      reward: false,
      reason: "The invite could not be verified.",
    };
  }
  if (preview.guildId === policy.ownGuildId) {
    return {
      record: unverifiedRecord(input, inviteCode, "own-server"),
      reward: false,
      reason: "The server's own invite does not count.",
    };
  }
  if (
    policy.minimumPartnerSize !== undefined &&
    (preview.memberCount === undefined || preview.memberCount < policy.minimumPartnerSize)
  ) {
    return {
      record: unverifiedRecord(input, inviteCode, "too-small"),
      reward: false,
      reason: "The partner server does not meet the minimum size.",
    };
  }
  const duplicate = recent.find(
    (record) =>
      record.partnerGuildId === preview.guildId &&
      input.recordedAt.getTime() - record.recordedAt.getTime() < policy.cooldownMs &&
      !record.removedAt,
  );
  if (duplicate) {
    return {
      record: unverifiedRecord(input, inviteCode, "cooldown"),
      reward: false,
      reason: "The same partner is inside the repeat cooldown.",
    };
  }
  return {
    record: {
      id: input.id,
      botId: input.botId,
      guildId: input.guildId,
      managerId: input.managerId,
      messageId: input.messageId,
      partnerGuildId: preview.guildId,
      partnerName: preview.guildName,
      inviteCode,
      verified: true,
      rewardedXp: policy.xpPerPartnership,
      recordedAt: new Date(input.recordedAt),
    },
    reward: true,
  };
}

export function reversePartnership(
  record: PartnershipRecord,
  deletedAt: Date,
  windowMs: number,
): { reverse: boolean; xp: number; reason?: string } {
  if (record.removedAt) {
    return { reverse: false, xp: 0, reason: "The record is already reversed." };
  }
  const age = deletedAt.getTime() - record.recordedAt.getTime();
  if (!record.verified || age < 0 || age > windowMs) {
    return { reverse: false, xp: 0, reason: "The reversal window has passed." };
  }
  return { reverse: true, xp: record.rewardedXp };
}

export function partnerLeaderboard(
  records: readonly PartnershipRecord[],
): readonly { memberId: string; count: number; xp: number }[] {
  const totals = new Map<string, { memberId: string; count: number; xp: number }>();
  for (const record of records.filter((item) => item.verified && !item.removedAt)) {
    const current = totals.get(record.managerId) ?? {
      memberId: record.managerId,
      count: 0,
      xp: 0,
    };
    current.count += 1;
    current.xp += record.rewardedXp;
    totals.set(record.managerId, current);
  }
  return [...totals.values()].sort(
    (a, b) => b.count - a.count || b.xp - a.xp || a.memberId.localeCompare(b.memberId),
  );
}

function unverifiedRecord(
  input: {
    id: string;
    botId: string;
    guildId: string;
    managerId: string;
    messageId: string;
    recordedAt: Date;
  },
  inviteCode: string,
  reason: string,
): PartnershipRecord {
  return {
    id: input.id,
    botId: input.botId,
    guildId: input.guildId,
    managerId: input.managerId,
    messageId: input.messageId,
    inviteCode,
    verified: false,
    rewardedXp: 0,
    recordedAt: new Date(input.recordedAt),
    validationReason: reason,
  };
}
