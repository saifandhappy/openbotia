import { AiPrivacyDeniedError } from "./errors.js";
import { assertTenantIdentity } from "./tenant.js";
import type { AiFeature, AiMessage, AiTenantIdentity } from "./types.js";

function choiceKey(tenant: AiTenantIdentity, userId: string): string {
  assertTenantIdentity(tenant);
  return `${tenant.botId}:${userId}`;
}

function featureKey(tenant: AiTenantIdentity, feature: AiFeature): string {
  assertTenantIdentity(tenant);
  return `${tenant.botId}:${tenant.guildId ?? ""}:${feature}`;
}

export interface AiPrivacyStore {
  isUserOptedOut(tenant: AiTenantIdentity, userId: string): Promise<boolean>;
  setUserOptOut(tenant: AiTenantIdentity, userId: string, optedOut: boolean): Promise<void>;
  isFeatureEnabled(tenant: AiTenantIdentity, feature: AiFeature): Promise<boolean>;
  setFeatureEnabled(tenant: AiTenantIdentity, feature: AiFeature, enabled: boolean): Promise<void>;
}

export class MemoryAiPrivacyStore implements AiPrivacyStore {
  private readonly userChoices = new Map<string, boolean>();
  private readonly featureChoices = new Map<string, boolean>();

  async isUserOptedOut(tenant: AiTenantIdentity, userId: string): Promise<boolean> {
    return this.userChoices.get(choiceKey(tenant, userId)) ?? false;
  }

  async setUserOptOut(tenant: AiTenantIdentity, userId: string, optedOut: boolean): Promise<void> {
    this.userChoices.set(choiceKey(tenant, userId), optedOut);
  }

  async isFeatureEnabled(tenant: AiTenantIdentity, feature: AiFeature): Promise<boolean> {
    return this.featureChoices.get(featureKey(tenant, feature)) ?? false;
  }

  async setFeatureEnabled(
    tenant: AiTenantIdentity,
    feature: AiFeature,
    enabled: boolean,
  ): Promise<void> {
    this.featureChoices.set(featureKey(tenant, feature), enabled);
  }
}

export class AiPrivacyPolicy {
  private readonly store: AiPrivacyStore;

  constructor(store: AiPrivacyStore = new MemoryAiPrivacyStore()) {
    this.store = store;
  }

  async requireServerOptIn(tenant: AiTenantIdentity, feature: AiFeature): Promise<void> {
    const enabled = await this.store.isFeatureEnabled(tenant, feature);
    if (!enabled) {
      throw new AiPrivacyDeniedError(
        `AI feature "${feature}" is not enabled by this server. AI features are opt-in.`,
      );
    }

    if (tenant.userId !== undefined) {
      const optedOut = await this.store.isUserOptedOut(tenant, tenant.userId);
      if (optedOut) {
        throw new AiPrivacyDeniedError(
          "This member opted out of AI processing for the current bot identity.",
        );
      }
    }
  }

  async filterMessages(
    tenant: AiTenantIdentity,
    messages: readonly AiMessage[],
  ): Promise<readonly AiMessage[]> {
    const filtered: AiMessage[] = [];
    for (const message of messages) {
      if (
        message.authorId !== undefined &&
        (await this.store.isUserOptedOut(tenant, message.authorId))
      ) {
        continue;
      }
      filtered.push({ ...message, untrusted: true });
    }
    return filtered;
  }

  async setUserOptOut(tenant: AiTenantIdentity, userId: string, optedOut: boolean): Promise<void> {
    await this.store.setUserOptOut(tenant, userId, optedOut);
  }

  async setServerFeature(
    tenant: AiTenantIdentity,
    feature: AiFeature,
    enabled: boolean,
  ): Promise<void> {
    await this.store.setFeatureEnabled(tenant, feature, enabled);
  }
}
