import type { JsonObject, JsonValue } from "@openbotia/core";

export type AiFeature = "assistant" | "ask" | "character" | "wrapped-summary" | "rewrite";

export type AiMessageRole = "user" | "assistant" | "tool";
export type AiEffort = "low" | "medium" | "high";
export type AiStopReason =
  "complete" | "tool_use" | "max_tokens" | "refusal" | "content_filter" | "error";

export interface AiTenantIdentity {
  readonly botId: string;
  readonly guildId?: string;
  readonly userId?: string;
}

export interface AiMessage {
  readonly role: AiMessageRole;
  readonly content: string;
  readonly authorId?: string;
  readonly displayName?: string;
  readonly untrusted?: boolean;
}

export interface AiToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
}

export interface AiToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: JsonValue;
}

export interface AiRequest {
  readonly tenant: AiTenantIdentity;
  readonly feature: AiFeature;
  readonly system: string;
  readonly messages: readonly AiMessage[];
  readonly model?: string;
  readonly effort: AiEffort;
  readonly tools?: readonly AiToolDefinition[];
  readonly toolChoice?: "auto";
  readonly maxOutputTokens: number;
  readonly estimatedCostMicros?: number;
  readonly metadata?: JsonObject;
  readonly cacheKey?: string;
}

export interface AiUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly costMicros?: number;
}

export interface AiCompletion {
  readonly responseId: string;
  readonly model: string;
  readonly stopReason: AiStopReason;
  readonly text?: string;
  readonly toolCalls: readonly AiToolCall[];
  readonly usage: AiUsage;
}

export type AiStreamEvent =
  | { readonly type: "text"; readonly delta: string }
  | { readonly type: "tool"; readonly delta: string }
  | { readonly type: "final"; readonly completion: AiCompletion };

export interface AiProvider {
  readonly id: string;
  readonly configured: boolean;
  complete(request: AiRequest): Promise<AiCompletion>;
  stream(request: AiRequest): AsyncIterable<AiStreamEvent>;
  countTokens(request: Pick<AiRequest, "system" | "messages" | "tools">): Promise<number>;
}

export interface AiQuotaPolicy {
  readonly perUserPerDay?: number;
  readonly perGuildPerDay?: number;
  readonly perFeatureResourcePerDay?: number;
  readonly sharedRequestsPerDay?: number;
  readonly instanceSpendCapMicros?: number;
}

export interface AiQuotaOptions {
  readonly resourceId?: string;
}
