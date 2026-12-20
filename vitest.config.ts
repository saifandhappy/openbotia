import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@openbotia/core": fromRoot("./packages/core/src/index.ts"),
      "@openbotia/db": fromRoot("./packages/db/src/index.ts"),
      "@openbotia/discord": fromRoot("./packages/discord/src/index.ts"),
      "@openbotia/i18n": fromRoot("./packages/i18n/src/index.ts"),
      "@openbotia/info": fromRoot("./modules/utilities/info/src/index.ts"),
      "@openbotia/scripting": fromRoot("./packages/scripting/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    fsModuleCache: false,
    include: ["**/*.test.ts"],
    exclude: ["**/dist/**", "**/node_modules/**"],
    coverage: {
      provider: "v8",
    },
  },
});
