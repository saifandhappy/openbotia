import type { AiFeature, AiTenantIdentity } from "./types.js";

export class AiError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "AiError";
    this.code = code;
  }
}

export class AiNotConfiguredError extends AiError {
  readonly feature: AiFeature;

  constructor(feature: AiFeature) {
    super(
      "ai_not_configured",
      `AI feature "${feature}" is not configured. Set an AI provider before enabling it.`,
    );
    this.name = "AiNotConfiguredError";
    this.feature = feature;
  }
}

export class AiPrivacyDeniedError extends AiError {
  constructor(message = "AI processing is disabled by a member or server privacy choice.") {
    super("ai_privacy_denied", message);
    this.name = "AiPrivacyDeniedError";
  }
}

export class AiQuotaExceededError extends AiError {
  readonly scope: "user" | "guild" | "resource" | "instance";
  readonly resetAt: string;
  readonly limit: number;
  readonly current: number;

  constructor(
    scope: "user" | "guild" | "resource" | "instance",
    limit: number,
    current: number,
    resetAt: Date,
  ) {
    super(
      "ai_quota_exceeded",
      `The ${scope} AI request quota has been reached. It resets at ${resetAt.toISOString()}.`,
    );
    this.name = "AiQuotaExceededError";
    this.scope = scope;
    this.limit = limit;
    this.current = current;
    this.resetAt = resetAt.toISOString();
  }
}

export class AiSpendCapExceededError extends AiError {
  readonly resetAt: string;
  readonly limit: number;
  readonly projected: number;

  constructor(limit: number, projected: number, resetAt: Date) {
    super(
      "ai_spend_cap_exceeded",
      `The instance AI spending cap has been reached. It resets at ${resetAt.toISOString()}.`,
    );
    this.name = "AiSpendCapExceededError";
    this.limit = limit;
    this.projected = projected;
    this.resetAt = resetAt.toISOString();
  }
}

export class AiProposalValidationError extends AiError {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super("ai_proposal_invalid", `AI proposal failed validation: ${issues.join("; ")}`);
    this.name = "AiProposalValidationError";
    this.issues = issues;
  }
}

export class AiTenantBoundaryError extends AiError {
  readonly expected: AiTenantIdentity;
  readonly actual: AiTenantIdentity;

  constructor(expected: AiTenantIdentity, actual: AiTenantIdentity) {
    super("ai_tenant_mismatch", "AI data cannot cross bot or server identity boundaries.");
    this.name = "AiTenantBoundaryError";
    this.expected = expected;
    this.actual = actual;
  }
}
