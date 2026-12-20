import { z } from "zod";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  HOST: z.string().min(1).default("127.0.0.1"),
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),
  PUBLIC_BASE_URL: z.url().default("http://127.0.0.1:4000"),
  WEB_BASE_URL: z.url().default("http://127.0.0.1:3000"),
  WEB_ORIGINS: z.string().default("http://127.0.0.1:3000"),
  COOKIE_SECURE: z.enum(["true", "false"]).optional(),
  SESSION_STORE: z.enum(["unavailable", "memory"]).default("unavailable"),
  SESSION_IDLE_SECONDS: z.coerce.number().int().min(300).max(86_400).default(7_200),
  SESSION_LIFETIME_SECONDS: z.coerce.number().int().min(3_600).max(604_800).default(86_400),
  OPERATOR_MAX_AGE_SECONDS: z.coerce.number().int().min(60).max(3_600).default(900),
  OPERATOR_USER_IDS: z.string().default(""),
  DISCORD_APPLICATION_ID: z
    .string()
    .regex(/^[0-9]{2,20}$/)
    .optional(),
  DISCORD_CLIENT_ID: z
    .string()
    .regex(/^[0-9]{2,20}$/)
    .optional(),
  DISCORD_CLIENT_SECRET: z.string().min(1).optional(),
  TOKEN_VAULT_KEY: z.string().min(1).optional(),
  DATABASE_URL: z.string().min(1).optional(),
});

export type ApiConfig = z.infer<typeof environmentSchema> & {
  allowedOrigins: readonly string[];
  secureCookies: boolean;
  operatorUserIds: ReadonlySet<string>;
};

export function loadApiConfig(environment: NodeJS.ProcessEnv = process.env): ApiConfig {
  const parsed = environmentSchema.parse(environment);
  const configuredOrigins = parsed.WEB_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (configuredOrigins.length === 0 || configuredOrigins.includes("*")) {
    throw new Error("WEB_ORIGINS must contain explicit origins and cannot use '*'.");
  }
  const allowedOrigins: string[] = [];
  for (const origin of configuredOrigins) {
    const url = new URL(origin);
    if (!["http:", "https:"].includes(url.protocol) || url.pathname !== "/" || url.search) {
      throw new Error(`WEB_ORIGINS contains an invalid origin: ${origin}`);
    }
    allowedOrigins.push(url.origin);
  }
  validateHttpUrl(parsed.PUBLIC_BASE_URL, "PUBLIC_BASE_URL");
  validateHttpUrl(parsed.WEB_BASE_URL, "WEB_BASE_URL");
  const secureCookies =
    parsed.COOKIE_SECURE === undefined
      ? parsed.NODE_ENV === "production"
      : parsed.COOKIE_SECURE === "true";
  if (parsed.NODE_ENV === "production") {
    if (!secureCookies) {
      throw new Error("COOKIE_SECURE cannot be false in production.");
    }
    if (parsed.SESSION_STORE === "memory") {
      throw new Error("A persistent session store is required in production.");
    }
    const publicUrl = new URL(parsed.PUBLIC_BASE_URL);
    if (publicUrl.protocol !== "https:") {
      throw new Error("PUBLIC_BASE_URL must use HTTPS in production.");
    }
  }
  const operatorUserIds = new Set(
    parsed.OPERATOR_USER_IDS.split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
  for (const id of operatorUserIds) {
    if (!/^[0-9]{2,20}$/.test(id)) {
      throw new Error(`OPERATOR_USER_IDS contains an invalid Discord id: ${id}`);
    }
  }

  return { ...parsed, allowedOrigins, secureCookies, operatorUserIds };
}

function validateHttpUrl(value: string, name: string): void {
  if (!["http:", "https:"].includes(new URL(value).protocol)) {
    throw new Error(`${name} must use HTTP or HTTPS.`);
  }
}
