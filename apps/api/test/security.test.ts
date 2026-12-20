import { describe, expect, it } from "vitest";

import { loadApiConfig } from "../src/config.js";
import { AesGcmTokenVault } from "../src/security/crypto.js";
import { buildApiServer } from "../src/server.js";
import { createTestApi } from "./test-helpers.js";

describe("web security boundaries", () => {
  it("refuses a route that forgot an authorization policy", async () => {
    const test = createTestApi();
    const app = await buildApiServer(test.dependencies, { logger: false });
    app.get("/unclassified-test-route", async () => ({ ok: true }));

    const response = await app.inject({ method: "GET", url: "/unclassified-test-route" });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ error: { code: "route_authorization_missing" } });
    await app.close();
  });

  it("reports unavailable readiness instead of a fabricated healthy service", async () => {
    const test = createTestApi();
    test.dependencies.sessionStore = test.sessions;
    const app = await buildApiServer(test.dependencies, { logger: false });

    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      status: "unavailable",
      checks: { database: "unavailable" },
    });
    await app.close();
  });

  it("normalizes web origins and ignores unrelated process environment", () => {
    const config = loadApiConfig({
      NODE_ENV: "development",
      WEB_ORIGINS: "https://web.example.test/, http://localhost:3000",
      PATH: "unrelated-value",
    });
    expect(config.allowedOrigins).toEqual(["https://web.example.test", "http://localhost:3000"]);
  });

  it("refuses insecure production cookies and process-local sessions", () => {
    expect(() => loadApiConfig({ NODE_ENV: "production", COOKIE_SECURE: "false" })).toThrow(
      "COOKIE_SECURE",
    );
    expect(() => loadApiConfig({ NODE_ENV: "production", SESSION_STORE: "memory" })).toThrow(
      "persistent session store",
    );
  });

  it("authenticates encrypted OAuth tokens and detects tampering", async () => {
    const vault = new AesGcmTokenVault(
      Buffer.from("fedcba9876543210fedcba9876543210", "ascii").toString("base64url"),
    );
    const original = {
      accessToken: "access",
      refreshToken: "refresh",
      expiresAt: Date.now() + 1_000,
    };
    const sealed = await vault.seal(original);

    await expect(vault.open(sealed)).resolves.toEqual(original);
    await expect(vault.open(`${sealed.slice(0, -1)}x`)).rejects.toThrow();
  });
});
