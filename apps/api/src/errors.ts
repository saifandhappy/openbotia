import type { ApiProblem } from "@openbotia/sdk";

export class ApiHttpError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly field?: string;
  readonly expose: boolean;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    options: { field?: string; expose?: boolean; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ApiHttpError";
    this.statusCode = statusCode;
    this.code = code;
    this.expose = options.expose ?? statusCode < 500;
    if (options.field !== undefined) {
      this.field = options.field;
    }
  }
}

export function problem(error: ApiHttpError, requestId: string): { error: ApiProblem } {
  const result: ApiProblem = {
    code: error.code,
    message: error.expose ? error.message : "The OpenBotia API could not complete this request.",
    requestId,
  };
  if (error.field !== undefined && error.expose) {
    result.field = error.field;
  }
  return { error: result };
}

export const unavailable = (capability: string): ApiHttpError =>
  new ApiHttpError(
    503,
    "capability_unavailable",
    `${capability} is not configured for this OpenBotia instance.`,
  );

export const unauthenticated = (): ApiHttpError =>
  new ApiHttpError(401, "authentication_required", "Sign in with Discord to continue.");

export const forbidden = (message = "This action is not permitted."): ApiHttpError =>
  new ApiHttpError(403, "permission_denied", message);

export const tenantNotFound = (): ApiHttpError =>
  new ApiHttpError(404, "guild_not_found", "This server or resource is unavailable.");

export const conflict = (message: string): ApiHttpError =>
  new ApiHttpError(409, "version_conflict", message);
