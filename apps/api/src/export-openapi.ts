import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { infoManifest } from "@openbotia/info";
import { serializeModuleManifests } from "@openbotia/web";

import { createUnavailableDependencies } from "./dependencies.js";
import { buildApiServer } from "./server.js";

const manifest = serializeModuleManifests([infoManifest]);
const app = await buildApiServer(createUnavailableDependencies(manifest), { logger: false });
await app.ready();
const document = app.swagger();
await app.close();

const output = resolve(dirname(fileURLToPath(import.meta.url)), "../openapi/openapi.json");
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(document, null, 2)}\n`, "utf8");
console.info(`Wrote ${output}`);
