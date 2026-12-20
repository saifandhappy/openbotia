import { z } from "zod";

const environmentSchema = z.object({
  DATABASE_URL: z.string().url(),
  DISCORD_TOKEN: z.preprocess(
    (value) => (typeof value === "string" && value.trim().length === 0 ? undefined : value),
    z.string().min(1).optional(),
  ),
  DISCORD_APPLICATION_ID: z.string().regex(/^\d+$/u).default("1"),
  BOT_NAME: z.string().min(1).max(100).default("OpenBotia"),
  REGISTER_SLASH_COMMANDS: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  HEALTH_PORT: z.coerce.number().int().min(1).max(65_535).default(8080),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  OPENBOTIA_VERSION: z.string().default("0.0.1"),
});

export type BotConfig = z.infer<typeof environmentSchema>;

export function loadBotConfig(environment = process.env): BotConfig {
  const result = environmentSchema.safeParse(environment);
  if (!result.success) {
    throw new Error(
      `Invalid bot configuration: ${result.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  return result.data;
}
