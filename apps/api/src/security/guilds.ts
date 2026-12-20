import type { GuildSummary } from "@openbotia/sdk";

import type { GuildAuthorization, GuildAuthorizationProvider } from "../domain.js";
import { ApiHttpError } from "../errors.js";
import { sha256 } from "./crypto.js";

const MANAGE_SERVER = 1n << 5n;
const ADMINISTRATOR = 1n << 3n;
const CACHE_TTL_MS = 30_000;

interface CacheEntry {
  expiresAt: number;
  guilds: GuildSummary[];
}

export class DiscordGuildAuthorizationProvider implements GuildAuthorizationProvider {
  readonly available = true;
  private readonly fetcher: typeof globalThis.fetch;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(fetcher: typeof globalThis.fetch = globalThis.fetch) {
    this.fetcher = fetcher;
  }

  async authorize(accessToken: string, guildId: string): Promise<GuildAuthorization | undefined> {
    const guild = (await this.guilds(accessToken)).find((item) => item.id === guildId);
    if (!guild) {
      return undefined;
    }
    const manageServer = guild.owner || guild.permissions.includes("manage_server");
    return {
      guild,
      manageServer,
      administrator: guild.owner || guild.permissions.includes("administrator"),
    };
  }

  async guilds(accessToken: string): Promise<GuildSummary[]> {
    const key = sha256(accessToken);
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return structuredClone(cached.guilds);
    }
    if (this.cache.size > 1_000) {
      this.pruneCache();
    }
    const guilds = await this.fetchGuildPages(accessToken);
    this.cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, guilds });
    return structuredClone(guilds);
  }

  private async fetchGuildPages(accessToken: string): Promise<GuildSummary[]> {
    const result: GuildSummary[] = [];
    let after: string | undefined;
    for (let page = 0; page < 10; page += 1) {
      const url = new URL("https://discord.com/api/v10/users/@me/guilds");
      url.searchParams.set("limit", "200");
      if (after) {
        url.searchParams.set("after", after);
      }
      const response = await this.fetchDiscord(url, accessToken);
      const parsed: unknown = await response.json();
      if (!Array.isArray(parsed)) {
        throw this.invalidGuildResponse();
      }
      const guilds = parsed.map(parseGuild);
      result.push(...guilds);
      if (guilds.length < 200) {
        break;
      }
      after = guilds.at(-1)?.id;
      if (!after) {
        throw this.invalidGuildResponse();
      }
    }
    return result;
  }

  private async fetchDiscord(url: URL, accessToken: string): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(url, {
        headers: { authorization: `Bearer ${accessToken}` },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new ApiHttpError(502, "discord_unavailable", "Discord could not be reached.", {
        cause: error,
      });
    }
    if (!response.ok) {
      throw new ApiHttpError(
        response.status === 401 ? 401 : 502,
        response.status === 401 ? "session_expired" : "discord_unavailable",
        response.status === 401
          ? "The Discord session expired. Sign in again."
          : "Discord could not complete the current request.",
      );
    }
    return response;
  }

  private pruneCache(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) {
        this.cache.delete(key);
      }
    }
  }

  private invalidGuildResponse(): ApiHttpError {
    return new ApiHttpError(502, "discord_unavailable", "Discord returned an invalid server list.");
  }
}

export class UnavailableGuildAuthorizationProvider implements GuildAuthorizationProvider {
  readonly available = false;

  authorize(): Promise<GuildAuthorization | undefined> {
    return Promise.resolve(undefined);
  }
  guilds(): Promise<GuildSummary[]> {
    return Promise.reject(
      new ApiHttpError(503, "guilds_unavailable", "Discord sign-in is not configured."),
    );
  }
}

function parseGuild(value: unknown): GuildSummary {
  if (!isRecord(value)) {
    throw new ApiHttpError(502, "discord_unavailable", "Discord returned an invalid server entry.");
  }
  const id = requiredString(value, "id");
  const name = requiredString(value, "name");
  const owner = value["owner"] === true;
  const permissionValue = value["permissions"];
  let permissionBits: bigint;
  try {
    permissionBits =
      typeof permissionValue === "string" || typeof permissionValue === "number"
        ? BigInt(permissionValue)
        : 0n;
  } catch {
    throw new ApiHttpError(
      502,
      "discord_unavailable",
      "Discord returned invalid server permissions.",
    );
  }
  const permissions = [
    ...(permissionBits & ADMINISTRATOR ? ["administrator"] : []),
    ...(permissionBits & MANAGE_SERVER ? ["manage_server"] : []),
  ];
  const icon = typeof value["icon"] === "string" ? value["icon"] : undefined;
  return {
    id,
    name,
    owner,
    permissions,
    ...(icon ? { iconUrl: `https://cdn.discordapp.com/icons/${id}/${icon}.png` } : {}),
  };
}

function requiredString(value: Record<string, unknown>, key: string): string {
  const result = value[key];
  if (typeof result !== "string" || result.length === 0) {
    throw new ApiHttpError(502, "discord_unavailable", "Discord returned an invalid server entry.");
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
