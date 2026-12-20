import { AiNotConfiguredError } from "./errors.js";
import { AiPrivacyPolicy, MemoryAiPrivacyStore } from "./privacy.js";
import { MemoryAiUsageLedger } from "./quota.js";
import type { AiUsageLedger } from "./quota.js";
import type {
  AiCompletion,
  AiProvider,
  AiQuotaOptions,
  AiQuotaPolicy,
  AiRequest,
  AiStreamEvent,
} from "./types.js";

export interface AiGatewayOptions {
  readonly provider?: AiProvider;
  readonly privacy?: AiPrivacyPolicy;
  readonly usage?: AiUsageLedger;
  readonly quotas?: AiQuotaPolicy;
}

export class AiGateway {
  private readonly provider: AiProvider | undefined;
  private readonly privacy: AiPrivacyPolicy;
  private readonly usage: AiUsageLedger;
  private readonly quotas: AiQuotaPolicy;

  constructor(options: AiGatewayOptions = {}) {
    this.provider = options.provider;
    this.privacy = options.privacy ?? new AiPrivacyPolicy(new MemoryAiPrivacyStore());
    this.usage = options.usage ?? new MemoryAiUsageLedger();
    this.quotas = options.quotas ?? {};
  }

  get configured(): boolean {
    return this.provider?.configured === true;
  }

  get providerId(): string | undefined {
    return this.provider?.configured ? this.provider.id : undefined;
  }

  async complete(input: AiRequest, quotaOptions: AiQuotaOptions = {}): Promise<AiCompletion> {
    const provider = this.requireProvider(input.feature);
    await this.privacy.requireServerOptIn(input.tenant, input.feature);
    const messages = await this.privacy.filterMessages(input.tenant, input.messages);
    const reservation = await this.usage.reserve(
      input.tenant,
      input.feature,
      this.quotas,
      input.estimatedCostMicros ?? 0,
      quotaOptions,
    );

    try {
      const completion = await provider.complete({ ...input, messages });
      await this.usage.commit(reservation, completion.usage);
      return completion;
    } catch (error) {
      await this.usage.release(reservation);
      throw error;
    }
  }

  async *stream(input: AiRequest, quotaOptions: AiQuotaOptions = {}): AsyncIterable<AiStreamEvent> {
    const provider = this.requireProvider(input.feature);
    await this.privacy.requireServerOptIn(input.tenant, input.feature);
    const messages = await this.privacy.filterMessages(input.tenant, input.messages);
    const reservation = await this.usage.reserve(
      input.tenant,
      input.feature,
      this.quotas,
      input.estimatedCostMicros ?? 0,
      quotaOptions,
    );
    let final: AiCompletion | undefined;

    try {
      for await (const event of provider.stream({ ...input, messages })) {
        if (event.type === "final") {
          final = event.completion;
        }
        yield event;
      }
      if (!final) {
        throw new Error("The AI provider stream ended without a final completion.");
      }
      await this.usage.commit(reservation, final.usage);
    } catch (error) {
      await this.usage.release(reservation);
      throw error;
    }
  }

  async countTokens(
    input: Pick<AiRequest, "feature" | "system" | "messages" | "tools">,
  ): Promise<number> {
    const provider = this.requireProvider(input.feature);
    return provider.countTokens(input);
  }

  private requireProvider(feature: AiRequest["feature"]): AiProvider {
    if (!this.provider?.configured) {
      throw new AiNotConfiguredError(feature);
    }
    return this.provider;
  }
}
