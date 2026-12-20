import { describe, expect, it } from "vitest";

import {
  CommandAliasService,
  MemoryCommandAliasRepository,
  mergeAliasArguments,
  validateShortcut,
} from "../src/service.js";

function service() {
  const commands = new Set(["moderation ban", "ping", "role add"]);
  return new CommandAliasService(new MemoryCommandAliasRepository(), {
    commandExists: (path) => commands.has(path),
    builtinNameExists: (name) => ["ping", "ban", "help"].includes(name),
    currentPrefix: () => ",",
  });
}

describe("command aliases", () => {
  it("merges preset positional arguments before typed arguments and keeps flags last", async () => {
    const implementation = service();
    await implementation.add("bot", "guild", "tb", "moderation ban", "@member --delete 7", "staff");
    const resolved = await implementation.resolve("bot", "guild", 'tb "spam post" --time 1h');
    expect(resolved?.tokens).toEqual([
      "moderation",
      "ban",
      "@member",
      "spam post",
      "--delete",
      "7",
      "--time",
      "1h",
    ]);
    expect(mergeAliasArguments("role add", ["role"], ["@member"])).toEqual([
      "role",
      "add",
      "role",
      "@member",
    ]);
  });

  it("refuses built-ins, invalid shortcuts and missing targets", async () => {
    const implementation = service();
    await expect(
      implementation.add("bot", "guild", "ping", "moderation ban", "", "staff"),
    ).rejects.toThrow("built-in");
    await expect(
      implementation.add("bot", "guild", "gone", "missing command", "", "staff"),
    ).rejects.toThrow("does not exist");
    expect(() => validateShortcut("!!!", ",")).toThrow("contain a letter");
    expect(() => validateShortcut(",", ",")).toThrow("1-32");
  });

  it("flags an alias whose release target disappeared", async () => {
    const commands = new Set(["moderation ban"]);
    const implementation = new CommandAliasService(new MemoryCommandAliasRepository(), {
      commandExists: (path) => commands.has(path),
      builtinNameExists: () => false,
      currentPrefix: () => ",",
    });
    await implementation.add("bot", "guild", "tb", "moderation ban", "", "staff");
    commands.clear();
    expect((await implementation.list("bot", "guild"))[0]?.commandExists).toBe(false);
    await expect(implementation.resolve("bot", "guild", "tb @member")).rejects.toThrow(
      "no longer exists",
    );
  });
});
