import { loadApiConfig } from "./config.js";
import { createRuntimeDependencies } from "./runtime.js";
import { buildApiServer } from "./server.js";

const config = loadApiConfig();
const runtime = await createRuntimeDependencies(config);
const app = await buildApiServer(runtime.dependencies, { logger: true });
await app.listen({ host: config.HOST, port: config.PORT });

let stopping = false;
async function stop(signal: string): Promise<void> {
  if (stopping) {
    return;
  }
  stopping = true;
  app.log.info({ signal }, "Stopping API server.");
  await app.close();
  await runtime.close();
}

process.once("SIGINT", () => {
  void stop("SIGINT");
});
process.once("SIGTERM", () => {
  void stop("SIGTERM");
});
