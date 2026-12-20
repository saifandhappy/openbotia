import process from "node:process";
import { URL } from "node:url";

export function createHttpProcessor(target, options = {}) {
  const url = new URL(target);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("The load target must use http or https.");
  }
  const token = options.tokenEnvironmentVariable
    ? process.env[options.tokenEnvironmentVariable]
    : undefined;
  if (options.tokenEnvironmentVariable && !token) {
    throw new Error(
      `${options.tokenEnvironmentVariable} must be set when --token-env is supplied.`,
    );
  }

  return async (event) => {
    const response = await globalThis.fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(event),
      signal: globalThis.AbortSignal.timeout(options.timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`Load target returned HTTP ${response.status}.`);
    }
    await response.arrayBuffer();
  };
}
