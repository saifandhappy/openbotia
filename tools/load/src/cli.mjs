#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

import { loadReplayEvents } from "./events.mjs";
import { createHttpProcessor } from "./http.mjs";
import { loadProfile } from "./profile.mjs";
import { runLoadTest } from "./runner.mjs";

export async function main(argv = process.argv.slice(2)) {
  const options = parseOptions(argv);
  const profilePath = resolve(import.meta.dirname, "..", options.profile || "profiles/smoke.json");
  const profile = await loadProfile(profilePath);
  const replayEvents = options.events ? await loadReplayEvents(resolve(options.events)) : undefined;
  const processor = options.target
    ? createHttpProcessor(options.target, {
        timeoutMs: profile.requestTimeoutMs,
        ...(options.tokenEnv ? { tokenEnvironmentVariable: options.tokenEnv } : {}),
      })
    : undefined;
  const report = await runLoadTest(profile, {
    ...(replayEvents ? { replayEvents } : {}),
    ...(processor ? { processor } : {}),
  });
  const rendered = `${JSON.stringify(report, null, 2)}\n`;

  if (options.output) {
    const outputPath = resolve(options.output);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, rendered, "utf8");
  }
  globalThis.console.log(rendered.trimEnd());
  if (!report.passed) {
    process.exitCode = 1;
  }
}

function parseOptions(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--profile") {
      options.profile = argv[++index];
    } else if (argument === "--events") {
      options.events = argv[++index];
    } else if (argument === "--target") {
      options.target = argv[++index];
    } else if (argument === "--token-env") {
      options.tokenEnv = argv[++index];
    } else if (argument === "--output") {
      options.output = argv[++index];
    } else if (argument.startsWith("--")) {
      throw new Error(`Unknown option: ${argument}`);
    }
  }
  return options;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
