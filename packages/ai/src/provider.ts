import { AiNotConfiguredError } from "./errors.js";
import type { AiFeature, AiProvider } from "./types.js";

export class MissingAiProvider implements AiProvider {
  readonly id = "not-configured";
  readonly configured = false;

  complete(): never {
    throw new Error(
      "The missing AI provider must be requested with a feature through the AI gateway.",
    );
  }

  stream(): AsyncIterable<never> {
    throw new Error(
      "The missing AI provider must be requested with a feature through the AI gateway.",
    );
  }

  countTokens(): never {
    throw new Error(
      "The missing AI provider must be requested with a feature through the AI gateway.",
    );
  }
}

export class AiProviderRegistry {
  private readonly providers = new Map<string, AiProvider>();

  register(provider: AiProvider): this {
    this.providers.set(provider.id, provider);
    return this;
  }

  get(id: string): AiProvider | undefined {
    return this.providers.get(id);
  }

  require(id: string, feature: AiFeature): AiProvider {
    const provider = this.providers.get(id);
    if (!provider?.configured) {
      throw new AiNotConfiguredError(feature);
    }
    return provider;
  }
}

export const defaultAiModels = {
  default: "claude-opus-5-5",
  balanced: "claude-sonnet-5-5",
  economy: "claude-haiku-5-5",
} as const;
