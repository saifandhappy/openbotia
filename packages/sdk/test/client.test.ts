import { describe, expect, it, vi } from "vitest";

import { OpenBotiaApiError, OpenBotiaClient } from "../src/index.js";

describe("OpenBotiaClient", () => {
  it("calls the browser's native fetch with its window receiver", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json([]));
    try {
      const client = new OpenBotiaClient({ baseUrl: "https://api.example.test" });
      expect(await client.commands()).toEqual([]);
      expect(fetcher.mock.contexts[0]).toBe(globalThis);
    } finally {
      fetcher.mockRestore();
    }
  });

  it("encodes path values and sends the API key without browser credentials", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const client = new OpenBotiaClient({
      baseUrl: "https://api.example.test/root",
      apiKey: "obk_example",
      credentials: "omit",
      fetch: fetcher,
    });

    await client.ticket("123/456", "a.b");

    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe("https://api.example.test/root/v1/guilds/123%2F456/tickets/a.b");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer obk_example");
    expect(init?.credentials).toBe("omit");
  });

  it("requires a session CSRF token for state changes", async () => {
    const client = new OpenBotiaClient({
      baseUrl: "https://api.example.test",
      fetch: vi.fn<typeof fetch>(),
    });

    await expect(client.claimTicket("1", "2")).rejects.toThrow("CSRF token");
  });

  it("surfaces stable API problem codes", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "guild_forbidden",
            message: "This Discord server is unavailable.",
            requestId: "req-1",
          },
        }),
        { status: 403, headers: { "content-type": "application/json" } },
      ),
    );
    const client = new OpenBotiaClient({ baseUrl: "https://api.example.test", fetch: fetcher });

    const error = await client.status().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OpenBotiaApiError);
    expect(error).toMatchObject({ status: 403, code: "guild_forbidden", requestId: "req-1" });
  });
});
