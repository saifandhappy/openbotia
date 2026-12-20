import type { ProblemResponse } from "./types.js";

export class OpenBotiaApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string;
  readonly field?: string;

  constructor(status: number, problem: ProblemResponse["error"]) {
    super(problem.message);
    this.name = "OpenBotiaApiError";
    this.status = status;
    this.code = problem.code;
    this.requestId = problem.requestId;
    if (problem.field !== undefined) {
      this.field = problem.field;
    }
  }
}

export async function errorFromResponse(response: Response): Promise<OpenBotiaApiError> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return new OpenBotiaApiError(response.status, {
      code: "invalid_error_response",
      message: `OpenBotia returned HTTP ${response.status}.`,
      requestId: response.headers.get("x-request-id") ?? "unknown",
    });
  }

  if (isProblemResponse(body)) {
    return new OpenBotiaApiError(response.status, body.error);
  }
  return new OpenBotiaApiError(response.status, {
    code: "invalid_error_response",
    message: `OpenBotia returned HTTP ${response.status}.`,
    requestId: response.headers.get("x-request-id") ?? "unknown",
  });
}

function isProblemResponse(value: unknown): value is ProblemResponse {
  if (!isRecord(value) || !isRecord(value["error"])) {
    return false;
  }
  return (
    typeof value["error"]["code"] === "string" &&
    typeof value["error"]["message"] === "string" &&
    typeof value["error"]["requestId"] === "string" &&
    (value["error"]["field"] === undefined || typeof value["error"]["field"] === "string")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
