import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { SettingValidationError } from "@openbotia/core";

import type { ApiKeyRecord, DiscordOAuthClient } from "../src/domain.js";
import { UnavailableTicketService } from "../src/services/contracts.js";
import { buildApiServer } from "../src/server.js";
import { MemoryOAuthFlowStore } from "../src/security/stores.js";
import { createTestApi } from "./test-helpers.js";

const GUILD = "123456789012345678";
const OTHER_GUILD = "987654321098765432";

describe("OpenBotia API", () => {
  it("returns generated public contracts without requiring authentication", async () => {
    const test = createTestApi();
    const app = await buildApiServer(test.dependencies, { logger: false });
    const manifest = await app.inject({ method: "GET", url: "/v1/manifest" });
    const commands = await app.inject({ method: "GET", url: "/v1/commands?q=ping" });

    expect(manifest.statusCode).toBe(200);
    expect(manifest.json()).toMatchObject({ schemaVersion: 1 });
    expect(commands.statusCode).toBe(200);
    expect(commands.json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "info ping" })]),
    );
    await app.close();
  });

  it("fails closed on protected routes and without route backing services", async () => {
    const test = createTestApi();
    test.dependencies.tickets = new UnavailableTicketService();
    const app = await buildApiServer(test.dependencies, { logger: false });

    const unauthorized = await app.inject({
      method: "GET",
      url: `/v1/guilds/${GUILD}/settings/info.prefix`,
    });
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.json()).toMatchObject({ error: { code: "authentication_required" } });
    expect(test.settings.reads).toBe(0);

    const key = "obk_tenant_test";
    test.keys.set(key, apiKeyRecord(["tickets:read"]));
    const unavailable = await app.inject({
      method: "GET",
      url: `/v1/guilds/${GUILD}/tickets`,
      headers: { authorization: `Bearer ${key}` },
    });
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.json()).toMatchObject({ error: { code: "capability_unavailable" } });
    expect(test.tickets.calls).toBe(0);
    await app.close();
  });

  it("enforces CSRF and same-origin checks on session writes", async () => {
    const test = createTestApi();
    const session = await test.seedSession();
    const app = await buildApiServer(test.dependencies, { logger: false });
    const url = `/v1/guilds/${GUILD}/settings/info.prefix`;
    const body = { value: "!", expectedVersion: "v1" };

    const missingCsrf = await app.inject({
      method: "PUT",
      url,
      cookies: { "__Host-openbotia_session": session.cookie.split("=")[1]! },
      headers: { origin: "http://127.0.0.1:3000" },
      payload: body,
    });
    expect(missingCsrf.statusCode).toBe(403);
    expect(missingCsrf.json()).toMatchObject({ error: { code: "csrf_invalid" } });

    const foreignOrigin = await app.inject({
      method: "PUT",
      url,
      cookies: { "__Host-openbotia_session": session.cookie.split("=")[1]! },
      headers: {
        origin: "https://evil.example.test",
        "x-csrf-token": session.csrfToken,
      },
      payload: body,
    });
    expect(foreignOrigin.statusCode).toBe(403);

    const accepted = await app.inject({
      method: "PUT",
      url,
      cookies: { "__Host-openbotia_session": session.cookie.split("=")[1]! },
      headers: {
        origin: "http://127.0.0.1:3000",
        "x-csrf-token": session.csrfToken,
      },
      payload: body,
    });
    expect(accepted.statusCode).toBe(200);
    expect(test.settings.writes).toBe(1);
    await app.close();
  });

  it("returns a field error for values rejected by the settings registry", async () => {
    const test = createTestApi();
    const session = await test.seedSession();
    test.settings.update = async () => {
      throw new SettingValidationError("info.prefix", ["The prefix is too long."]);
    };
    const app = await buildApiServer(test.dependencies, { logger: false });
    try {
      const reply = await app.inject({
        method: "PUT",
        url: `/v1/guilds/${GUILD}/settings/info.prefix`,
        cookies: { "__Host-openbotia_session": session.cookie.split("=")[1]! },
        headers: { origin: "http://127.0.0.1:3000", "x-csrf-token": session.csrfToken },
        payload: { value: "123456789", expectedVersion: "v1" },
      });
      expect(reply.statusCode).toBe(422);
      expect(reply.json()).toMatchObject({ error: { code: "validation_failed", field: "value" } });
    } finally {
      await app.close();
    }
  });

  it("isolates tenants for sessions and API keys", async () => {
    const test = createTestApi();
    const session = await test.seedSession();
    const app = await buildApiServer(test.dependencies, { logger: false });

    const crossGuildSession = await app.inject({
      method: "GET",
      url: `/v1/guilds/${OTHER_GUILD}/settings/info.prefix`,
      cookies: { "__Host-openbotia_session": session.cookie.split("=")[1]! },
    });
    expect(crossGuildSession.statusCode).toBe(404);
    expect(test.settings.reads).toBe(0);

    const key = "obk_wrong_guild";
    test.keys.set(key, apiKeyRecord(["settings:read"]));
    const crossGuildKey = await app.inject({
      method: "GET",
      url: `/v1/guilds/${OTHER_GUILD}/settings/info.prefix`,
      headers: { authorization: `Bearer ${key}` },
    });
    expect(crossGuildKey.statusCode).toBe(404);
    expect(test.settings.reads).toBe(0);
    await app.close();
  });

  it("checks API key scopes before invoking a service", async () => {
    const test = createTestApi();
    const key = "obk_read_only";
    test.keys.set(key, apiKeyRecord(["tickets:read"]));
    const app = await buildApiServer(test.dependencies, { logger: false });

    const reply = await app.inject({
      method: "POST",
      url: `/v1/guilds/${GUILD}/tickets/ticket-1/close`,
      headers: { authorization: `Bearer ${key}` },
      payload: {},
    });
    expect(reply.statusCode).toBe(403);
    expect(reply.json()).toMatchObject({ error: { code: "permission_denied" } });
    expect(test.tickets.calls).toBe(0);
    await app.close();
  });

  it("uses state, PKCE and secure same-site cookies for OAuth", async () => {
    const test = createTestApi();
    const oauth: DiscordOAuthClient = {
      createAuthorizationUrl: ({ state, challenge, callbackUrl }) => {
        const url = new URL("https://discord.example.test/oauth2/authorize");
        url.searchParams.set("state", state);
        url.searchParams.set("code_challenge", challenge);
        url.searchParams.set("code_challenge_method", "S256");
        url.searchParams.set("redirect_uri", callbackUrl);
        return url;
      },
      exchangeCode: async () => ({
        accessToken: "access",
        refreshToken: "refresh",
        expiresAt: Date.now() + 60_000,
      }),
      refresh: async () => ({
        accessToken: "access",
        refreshToken: "refresh",
        expiresAt: Date.now() + 60_000,
      }),
      user: async () => ({ id: "42", username: "admin", displayName: "Admin" }),
    };
    test.dependencies.oauth = oauth;
    test.dependencies.oauthFlowStore = new MemoryOAuthFlowStore();
    test.dependencies.publicBaseUrl = "https://api.example.test";
    test.dependencies.webBaseUrl = "https://web.example.test";
    test.dependencies.allowedOrigins = ["https://web.example.test"];
    const app = await buildApiServer(test.dependencies, { logger: false });

    const start = await app.inject({ method: "GET", url: "/v1/auth/discord" });
    expect(start.statusCode).toBe(302);
    expect(start.headers["set-cookie"]).toContain("HttpOnly");
    expect(start.headers["set-cookie"]).toContain("Secure");
    expect(start.headers["set-cookie"]).toContain("SameSite=Lax");
    const location = new URL(start.headers.location ?? "");
    expect(location.searchParams.get("state")).toBeTruthy();
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");

    const flowCookie = String(start.headers["set-cookie"]).match(
      /__Host-openbotia_oauth=([^;]+)/,
    )?.[1];
    const callback = await app.inject({
      method: "GET",
      url: `/v1/auth/discord/callback?code=code&state=wrong-state-value`,
      cookies: { "__Host-openbotia_oauth": flowCookie ?? "" },
    });
    expect(callback.statusCode).toBe(400);
    expect(callback.json()).toMatchObject({ error: { code: "oauth_state_invalid" } });
    await app.close();
  });

  it("exports one documented operation for every route and combines CSRF with sessions", async () => {
    const test = createTestApi();
    const app = await buildApiServer(test.dependencies, { logger: false });
    await app.ready();
    const document = app.swagger() as {
      paths: Record<
        string,
        Record<string, { operationId?: string; security?: { [name: string]: string[] }[] }>
      >;
    };
    const operations = Object.entries(document.paths).flatMap(([path, methods]) =>
      Object.entries(methods)
        .filter(([method]) => ["get", "post", "put", "patch", "delete"].includes(method))
        .map(([method, operation]) => ({ path, method, operation })),
    );
    expect(operations.length).toBeGreaterThan(25);
    expect(operations.every(({ operation }) => Boolean(operation.operationId))).toBe(true);
    const settingWrite = operations.find(
      ({ operation }) => operation.operationId === "updateGuildSetting",
    )?.operation;
    expect(settingWrite?.security).toContainEqual(
      expect.objectContaining({ sessionCookie: [], csrfToken: [] }),
    );
    await app.close();
    const saved = await readFile(new URL("../openapi/openapi.json", import.meta.url), "utf8");
    expect(
      JSON.parse(JSON.stringify(document)),
      "Run pnpm --filter @openbotia/api openapi",
    ).toEqual(JSON.parse(saved));
  });
});

function apiKeyRecord(scopes: string[]): ApiKeyRecord {
  return {
    id: "key-1",
    name: "Test key",
    botId: "unconfigured",
    guildId: GUILD,
    creatorId: "42",
    scopes,
    createdAt: new Date().toISOString(),
  };
}
