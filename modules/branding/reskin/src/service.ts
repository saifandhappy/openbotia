import { tenantKey } from "@openbotia/ai";
import type { AiTenantIdentity } from "@openbotia/ai";

export interface ReskinProfile {
  readonly botId: string;
  readonly userId: string;
  readonly enabled: boolean;
  readonly name?: string;
  readonly avatarAssetId?: string;
  readonly colour?: string;
}

export interface ReskinServerPolicy {
  readonly allowed: boolean;
  readonly channels: readonly string[] | "all";
  readonly requireAvatarApproval: boolean;
  readonly approvedAvatarAssetIds?: ReadonlySet<string>;
}

export interface ReskinReplyContext {
  readonly tenant: AiTenantIdentity;
  readonly channelId: string;
  readonly actorId: string;
  readonly moderation: boolean;
  readonly entitled: boolean;
  readonly staffNames: readonly string[];
}

export interface ReskinWebhookIdentity {
  readonly name: string;
  readonly avatarAssetId?: string;
  readonly colour?: string;
}

export interface ReskinAuditSink {
  record(input: {
    readonly tenant: AiTenantIdentity;
    readonly actorId: string;
    readonly channelId: string;
    readonly name: string;
  }): Promise<void>;
}

export interface ReskinWebhookPool {
  acquire(
    tenant: AiTenantIdentity,
    channelId: string,
  ): Promise<{ readonly usable: boolean; readonly id: string }>;
}

export class ReskinPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReskinPolicyError";
  }
}

export function validateReskinName(
  name: string,
  staffNames: readonly string[],
  protectedNames: readonly string[] = ["discord", "discord staff", "openbotia"],
): string {
  const cleaned = name.normalize("NFKC").trim();
  if (cleaned.length < 1 || cleaned.length > 80) {
    throw new ReskinPolicyError("Reskin names must contain between 1 and 80 characters.");
  }
  const normalized = cleaned.toLocaleLowerCase("en-US");
  if (
    [...staffNames, ...protectedNames].some(
      (value) => value.normalize("NFKC").trim().toLocaleLowerCase("en-US") === normalized,
    )
  ) {
    throw new ReskinPolicyError("That reskin name is protected.");
  }
  return cleaned;
}

export class ReskinService {
  private readonly profiles = new Map<string, ReskinProfile>();
  private readonly webhooks: ReskinWebhookPool | undefined;
  private readonly audit: ReskinAuditSink | undefined;

  constructor(
    options: {
      readonly webhooks?: ReskinWebhookPool;
      readonly audit?: ReskinAuditSink;
    } = {},
  ) {
    this.webhooks = options.webhooks;
    this.audit = options.audit;
  }

  async setProfile(
    tenant: AiTenantIdentity,
    profile: ReskinProfile,
    staffNames: readonly string[],
  ): Promise<void> {
    if (tenant.botId !== profile.botId || tenant.userId !== profile.userId) {
      throw new ReskinPolicyError("The reskin profile crosses a bot or member boundary.");
    }
    const name =
      profile.name === undefined ? undefined : validateReskinName(profile.name, staffNames);
    this.profiles.set(
      this.profileKey(profile.botId, profile.userId),
      name === undefined ? profile : { ...profile, name },
    );
  }

  async prepareReply(
    context: ReskinReplyContext,
    server: ReskinServerPolicy,
  ): Promise<ReskinWebhookIdentity | undefined> {
    if (
      context.moderation ||
      !context.entitled ||
      !server.allowed ||
      (server.channels !== "all" && !server.channels.includes(context.channelId))
    ) {
      return undefined;
    }
    const profile = this.profiles.get(this.profileKey(context.tenant.botId, context.actorId));
    if (!profile?.enabled || profile.name === undefined) {
      return undefined;
    }
    validateReskinName(profile.name, context.staffNames);
    if (
      server.requireAvatarApproval &&
      profile.avatarAssetId !== undefined &&
      !server.approvedAvatarAssetIds?.has(profile.avatarAssetId)
    ) {
      return {
        name: profile.name,
        ...(profile.colour === undefined ? {} : { colour: profile.colour }),
      };
    }
    const webhook = await this.webhooks?.acquire(context.tenant, context.channelId);
    if (!webhook?.usable) {
      return undefined;
    }
    await this.audit?.record({
      tenant: context.tenant,
      actorId: context.actorId,
      channelId: context.channelId,
      name: profile.name,
    });
    return {
      name: profile.name,
      ...(profile.avatarAssetId === undefined ? {} : { avatarAssetId: profile.avatarAssetId }),
      ...(profile.colour === undefined ? {} : { colour: profile.colour }),
    };
  }

  private profileKey(botId: string, userId: string): string {
    return tenantKey({ botId, userId });
  }
}
