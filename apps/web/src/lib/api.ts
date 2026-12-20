import { OpenBotiaApiError, OpenBotiaClient } from "@openbotia/sdk";

export class WebConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebConfigurationError";
  }
}

export function createClient(): OpenBotiaClient {
  const baseUrl = process.env["NEXT_PUBLIC_API_URL"];
  if (!baseUrl) {
    throw new WebConfigurationError(
      "The API is not configured. Set NEXT_PUBLIC_API_URL before enabling live data.",
    );
  }
  return new OpenBotiaClient({ baseUrl });
}

export function errorMessage(error: unknown): string {
  if (error instanceof OpenBotiaApiError) {
    return `${error.message} (request ${error.requestId})`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "The request failed.";
}
