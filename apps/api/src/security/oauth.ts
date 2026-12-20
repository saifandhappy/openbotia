import type { SessionUser } from "@openbotia/sdk";

import type { SessionTokens, DiscordOAuthClient } from "../domain.js";
import { ApiHttpError } from "../errors.js";

interface DiscordOAuthOptions {
  clientId: string;
  clientSecret: string;
  fetch?: typeof globalThis.fetch;
}

export class DiscordHttpOAuthClient implements DiscordOAuthClient {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly fetcher: typeof globalThis.fetch;

  constructor(options: DiscordOAuthOptions) {
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.fetcher = options.fetch ?? globalThis.fetch;
  }

  createAuthorizationUrl(input: { state: string; challenge: string; callbackUrl: string }): URL {
    const url = new URL("https://discord.com/oauth2/authorize");
    url.searchParams.set("client_id", this.clientId);
    url.searchParams.set("redirect_uri", input.callbackUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "identify guilds");
    url.searchParams.set("state", input.state);
    url.searchParams.set("code_challenge", input.challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("prompt", "none");
    return url;
  }

  async exchangeCode(code: string, callbackUrl: string, verifier: string): Promise<SessionTokens> {
    return this.tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: callbackUrl,
      code_verifier: verifier,
    });
  }

  async refresh(tokens: SessionTokens): Promise<SessionTokens> {
    return this.tokenRequest({
      grant_type: "refresh_token",
      refresh_token: tokens.refreshToken,
    });
  }

  async user(accessToken: string): Promise<SessionUser> {
    const body = await this.discordRequest<Record<string, unknown>>(
      "https://discord.com/api/v10/users/@me",
      accessToken,
    );
    const id = readString(body, "id");
    const username = readString(body, "username");
    const globalName = optionalString(body, "global_name") ?? username;
    const avatar = optionalString(body, "avatar");
    const result: SessionUser = {
      id,
      username,
      displayName: globalName,
      ...(avatar ? { avatarUrl: `https://cdn.discordapp.com/avatars/${id}/${avatar}.png` } : {}),
    };
    return result;
  }

  private async tokenRequest(values: Record<string, string>): Promise<SessionTokens> {
    const form = new URLSearchParams({
      client_id: this.clientId,
      client_secret: this.clientSecret,
      ...values,
    });
    const response = await this.fetchDiscord("https://discord.com/api/v10/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form,
    });
    if (!response.ok) {
      throw new ApiHttpError(
        502,
        "discord_oauth_failed",
        "Discord did not accept the sign-in request.",
      );
    }
    const body: unknown = await response.json();
    if (!isRecord(body)) {
      throw new ApiHttpError(
        502,
        "discord_oauth_failed",
        "Discord returned an invalid token response.",
      );
    }
    const accessToken = readString(body, "access_token");
    const refreshToken = readString(body, "refresh_token");
    const expiresIn = readNumber(body, "expires_in");
    return {
      accessToken,
      refreshToken,
      expiresAt: Date.now() + expiresIn * 1_000,
    };
  }

  private async discordRequest<T>(url: string, token: string): Promise<T> {
    const response = await this.fetchDiscord(url, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new ApiHttpError(
        502,
        "discord_unavailable",
        "Discord could not complete the current request.",
      );
    }
    return (await response.json()) as T;
  }

  private async fetchDiscord(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetcher(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new ApiHttpError(502, "discord_unavailable", "Discord could not be reached.", {
        cause: error,
      });
    }
  }
}

function readString(value: Record<string, unknown>, key: string): string {
  const result = value[key];
  if (typeof result !== "string" || result.length === 0) {
    throw new ApiHttpError(502, "discord_oauth_failed", "Discord returned an invalid response.");
  }
  return result;
}

function optionalString(value: Record<string, unknown>, key: string): string | undefined {
  const result = value[key];
  return typeof result === "string" && result.length > 0 ? result : undefined;
}

function readNumber(value: Record<string, unknown>, key: string): number {
  const result = value[key];
  if (typeof result !== "number" || !Number.isFinite(result) || result <= 0) {
    throw new ApiHttpError(
      502,
      "discord_oauth_failed",
      "Discord returned an invalid token lifetime.",
    );
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
