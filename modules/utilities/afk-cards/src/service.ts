import { assertSameTenant } from "@openbotia/ai";
import type { AiTenantIdentity } from "@openbotia/ai";

export interface AfkCardMemberState {
  readonly tenant: AiTenantIdentity;
  readonly userId: string;
  readonly displayName: string;
  readonly avatarAssetId?: string;
  readonly reason: string;
  readonly awaySince: string;
  readonly expectedBackAt?: string;
  readonly currentTrack?: string;
  readonly bannerAssetId?: string;
  readonly theme: string;
}

export interface AfkCardDocument {
  readonly tenant: AiTenantIdentity;
  readonly userId: string;
  readonly displayName: string;
  readonly avatarAssetId?: string;
  readonly reason: string;
  readonly awayForMs: number;
  readonly expectedBackAt?: string;
  readonly currentTrack?: string;
  readonly bannerAssetId?: string;
  readonly theme: string;
}

export interface AfkCardRenderer {
  render(document: AfkCardDocument): Promise<Uint8Array>;
}

export interface AfkReasonFilter {
  validate(reason: string): Promise<boolean>;
}

export class AfkCardPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AfkCardPolicyError";
  }
}

export function safeAfkReason(reason: string): string {
  return reason
    .replace(/@(everyone|here)\b/gi, "@\u200b$1")
    .replace(/<@!?(\d+)>/g, "<@\u200b$1>")
    .replace(/<@&(\d+)>/g, "<@&\u200b$1>")
    .trim();
}

export class AfkCardService {
  private readonly renderer: AfkCardRenderer | undefined;
  private readonly reasonFilter: AfkReasonFilter;
  private readonly now: () => Date;

  constructor(
    options: {
      readonly renderer?: AfkCardRenderer;
      readonly reasonFilter?: AfkReasonFilter;
      readonly now?: () => Date;
    } = {},
  ) {
    this.renderer = options.renderer;
    this.reasonFilter = options.reasonFilter ?? {
      validate: async () => true,
    };
    this.now = options.now ?? (() => new Date());
  }

  async document(tenant: AiTenantIdentity, state: AfkCardMemberState): Promise<AfkCardDocument> {
    assertSameTenant(tenant, state.tenant, true);
    const reason = safeAfkReason(state.reason);
    if (!(await this.reasonFilter.validate(reason))) {
      throw new AfkCardPolicyError("The AFK reason is blocked by this server's content policy.");
    }
    const awaySince = Date.parse(state.awaySince);
    if (!Number.isFinite(awaySince)) {
      throw new AfkCardPolicyError("The AFK start time is invalid.");
    }
    return {
      tenant: { ...tenant },
      userId: state.userId,
      displayName: state.displayName,
      ...(state.avatarAssetId === undefined ? {} : { avatarAssetId: state.avatarAssetId }),
      reason,
      awayForMs: Math.max(0, this.now().getTime() - awaySince),
      ...(state.expectedBackAt === undefined ? {} : { expectedBackAt: state.expectedBackAt }),
      ...(state.currentTrack === undefined ? {} : { currentTrack: state.currentTrack }),
      ...(state.bannerAssetId === undefined ? {} : { bannerAssetId: state.bannerAssetId }),
      theme: state.theme,
    };
  }

  async render(tenant: AiTenantIdentity, state: AfkCardMemberState): Promise<Uint8Array> {
    if (!this.renderer) {
      throw new AfkCardPolicyError("The AFK card renderer is not configured.");
    }
    return this.renderer.render(await this.document(tenant, state));
  }
}
