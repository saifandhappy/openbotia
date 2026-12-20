import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import type { IncomingHttpHeaders, RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { LookupFunction } from "node:net";

export interface HardenedUrlFetchOptions {
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  retries?: number;
  allowedContentTypes?: readonly string[];
  allowedPorts?: readonly number[];
  headers?: Readonly<Record<string, string>>;
  retryAfterMs?: (attempt: number) => number;
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export interface HardenedUrlResponse {
  url: string;
  status: number;
  contentType: string;
  headers: Readonly<IncomingHttpHeaders>;
  body: Uint8Array;
}

export type HostResolver = (hostname: string) => Promise<readonly ResolvedAddress[]>;

export class HardenedFetchError extends Error {
  readonly code: "url" | "address" | "size" | "type" | "redirect" | "status" | "timeout";

  constructor(code: HardenedFetchError["code"], message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "HardenedFetchError";
    this.code = code;
  }
}

const DEFAULT_ALLOWED_PORTS = [80, 443] as const;
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_RETRIES = 2;

export class HardenedUrlFetcher {
  private readonly resolveHost: HostResolver;

  constructor(resolveHost: HostResolver = defaultResolver) {
    this.resolveHost = resolveHost;
  }

  async fetch(
    input: string | URL,
    options: HardenedUrlFetchOptions = {},
  ): Promise<HardenedUrlResponse> {
    const retries = options.retries ?? DEFAULT_RETRIES;
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await this.fetchAttempt(new URL(input.toString()), options);
      } catch (error) {
        lastError = error;
        if (
          attempt >= retries ||
          !isRetryableFetchError(error) ||
          (error instanceof HardenedFetchError && error.code !== "timeout")
        ) {
          throw error;
        }
        await delay(
          error instanceof RetryableFetchError && error.retryAfterMs !== undefined
            ? error.retryAfterMs
            : (options.retryAfterMs?.(attempt + 1) ?? Math.min(30_000, 250 * 2 ** attempt)),
        );
      }
    }
    throw lastError;
  }

  private async fetchAttempt(
    originalUrl: URL,
    options: HardenedUrlFetchOptions,
  ): Promise<HardenedUrlResponse> {
    const maxRedirects = options.maxRedirects ?? 5;
    let url = originalUrl;
    for (let redirects = 0; ; redirects += 1) {
      const address = await validatePublicUrl(
        url,
        this.resolveHost,
        options.allowedPorts ?? DEFAULT_ALLOWED_PORTS,
      );
      const response = await requestUrl(url, address, options);
      if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.location) {
        if (redirects >= maxRedirects) {
          throw new HardenedFetchError(
            "redirect",
            `The URL redirected more than ${maxRedirects} times.`,
          );
        }
        url = new URL(String(response.headers.location), url);
        continue;
      }
      if (response.status < 200 || response.status >= 300) {
        if ([408, 425, 429, 500, 502, 503, 504].includes(response.status)) {
          const rawRetryAfter = response.headers["retry-after"];
          const retryAfterMs =
            rawRetryAfter === undefined ? undefined : parseRetryAfter(String(rawRetryAfter));
          throw new RetryableFetchError(response.status, retryAfterMs);
        }
        throw new HardenedFetchError("status", `The URL returned HTTP status ${response.status}.`);
      }
      const contentType =
        String(response.headers["content-type"] ?? "")
          .split(";", 1)[0]
          ?.trim()
          .toLocaleLowerCase() ?? "";
      if (
        options.allowedContentTypes &&
        !options.allowedContentTypes.some((allowed) => contentTypeMatches(contentType, allowed))
      ) {
        throw new HardenedFetchError(
          "type",
          `Content type "${contentType || "unknown"}" is not allowed.`,
        );
      }
      return {
        url: url.toString(),
        status: response.status,
        contentType,
        headers: response.headers,
        body: response.body,
      };
    }
  }
}

export async function validatePublicUrl(
  url: URL,
  resolveHost: HostResolver = defaultResolver,
  allowedPorts: readonly number[] = DEFAULT_ALLOWED_PORTS,
): Promise<ResolvedAddress> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new HardenedFetchError("url", "Only HTTP and HTTPS URLs are allowed.");
  }
  if (url.username || url.password) {
    throw new HardenedFetchError("url", "Credentials are not allowed in fetched URLs.");
  }
  const hostname = url.hostname.replace(/^\[|\]$/gu, "").replace(/\.$/u, "");
  if (
    !hostname ||
    hostname.toLocaleLowerCase() === "localhost" ||
    hostname.toLocaleLowerCase().endsWith(".localhost") ||
    hostname.toLocaleLowerCase().endsWith(".local")
  ) {
    throw new HardenedFetchError("address", `Host "${hostname}" is not public.`);
  }
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  if (!allowedPorts.includes(port)) {
    throw new HardenedFetchError("url", `Port ${port} is not allowed.`);
  }

  if (isIP(hostname)) {
    assertPublicAddress(hostname);
    return { address: hostname, family: isIP(hostname) as 4 | 6 };
  }

  const addresses = await resolveHost(hostname);
  if (addresses.length === 0) {
    throw new HardenedFetchError("address", `Host "${hostname}" did not resolve.`);
  }
  for (const address of addresses) {
    assertPublicAddress(address.address);
  }
  return addresses[0] as ResolvedAddress;
}

export function assertPublicAddress(address: string): void {
  if (isPrivateAddress(address)) {
    throw new HardenedFetchError("address", `Address "${address}" is not public.`);
  }
}

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const [a = 0, b = 0, c = 0, d = 0] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 192 && b === 0 && c === 2) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224 ||
      d < 0
    );
  }
  if (family === 6) {
    const normalized = address.toLocaleLowerCase();
    if (normalized.startsWith("::ffff:")) {
      return isPrivateAddress(normalized.slice("::ffff:".length));
    }
    return (
      normalized === "::" ||
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      /^fe[89ab]/u.test(normalized) ||
      normalized.startsWith("ff") ||
      normalized.startsWith("2001:db8")
    );
  }
  return true;
}

async function defaultResolver(hostname: string): Promise<readonly ResolvedAddress[]> {
  const addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  return addresses.map(({ address, family }) => ({
    address,
    family: family as 4 | 6,
  }));
}

interface RawResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Uint8Array;
}

async function requestUrl(
  url: URL,
  address: ResolvedAddress,
  options: HardenedUrlFetchOptions,
): Promise<RawResponse> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  const lookup = ((hostname: string, lookupOptions: unknown, callback: unknown) => {
    const done = callback as (
      error: Error | null,
      addressOrAddresses: string | readonly { address: string; family: number }[],
      family?: number,
    ) => void;
    if (typeof lookupOptions === "object" && lookupOptions && "all" in lookupOptions) {
      done(null, [{ address: address.address, family: address.family }]);
      return;
    }
    done(null, address.address, address.family);
  }) as LookupFunction;

  return new Promise((resolve, reject) => {
    let requestTimedOut = false;
    const requestOptions: RequestOptions = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      headers: {
        accept: "*/*",
        "user-agent": "OpenBotia/0.0",
        ...options.headers,
      },
      lookup,
      ...(url.protocol === "https:" ? { servername: url.hostname } : {}),
    };
    const outgoing = request(requestOptions, (incoming) => {
      const chunks: Buffer[] = [];
      let received = 0;
      const contentLength = Number(incoming.headers["content-length"]);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        incoming.destroy(
          new HardenedFetchError("size", `Response exceeds the ${maxBytes}-byte limit.`),
        );
        return;
      }
      incoming.on("data", (chunk: Buffer) => {
        received += chunk.byteLength;
        if (received > maxBytes) {
          outgoing.destroy(
            new HardenedFetchError("size", `Response exceeds the ${maxBytes}-byte limit.`),
          );
          return;
        }
        chunks.push(chunk);
      });
      incoming.on("error", reject);
      incoming.on("end", () => {
        resolve({
          status: incoming.statusCode ?? 500,
          headers: incoming.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    outgoing.setTimeout(timeoutMs, () => {
      requestTimedOut = true;
      outgoing.destroy(
        new HardenedFetchError("timeout", `The request timed out after ${timeoutMs} ms.`),
      );
    });
    outgoing.on("error", (error) => {
      reject(
        requestTimedOut && !(error instanceof HardenedFetchError)
          ? new HardenedFetchError("timeout", `The request timed out after ${timeoutMs} ms.`, {
              cause: error,
            })
          : error,
      );
    });
    outgoing.end();
  });
}

class RetryableFetchError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;

  constructor(status: number, retryAfterMs?: number) {
    super(`The URL returned retryable HTTP status ${status}.`);
    this.name = "RetryableFetchError";
    this.status = status;
    if (retryAfterMs !== undefined) {
      this.retryAfterMs = retryAfterMs;
    }
  }
}

function isRetryableFetchError(error: unknown): boolean {
  return (
    error instanceof RetryableFetchError ||
    (error instanceof Error && "code" in error && typeof error.code === "string")
  );
}

function contentTypeMatches(actual: string, allowed: string): boolean {
  const normalized = allowed.trim().toLocaleLowerCase();
  return (
    normalized === actual ||
    normalized === "*/*" ||
    (normalized.endsWith("/*") && actual.startsWith(normalized.slice(0, -1)))
  );
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function parseRetryAfter(value: string): number | undefined {
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1_000;
  }
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}
