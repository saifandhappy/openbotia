import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";

import { SettingValidationError } from "@openbotia/core";

import type { ApiDependencies } from "./domain.js";
import { ApiHttpError, problem } from "./errors.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerDashboardRoutes } from "./routes/dashboard.js";
import { registerDeveloperRoutes } from "./routes/developer.js";
import { registerPublicRoutes } from "./routes/public.js";
import { registerAuthorization } from "./security/authorize.js";
import { sha256 } from "./security/crypto.js";

export interface ApiServerOptions {
  logger?: boolean;
}

export async function buildApiServer(
  dependencies: ApiDependencies,
  options: ApiServerOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    bodyLimit: 64 * 1_024,
    logger:
      options.logger === false
        ? false
        : {
            level: process.env["LOG_LEVEL"] ?? "info",
            redact: {
              paths: [
                "req.headers.authorization",
                "req.headers.cookie",
                'req.headers["x-csrf-token"]',
              ],
              censor: "[redacted]",
            },
          },
    requestIdHeader: "x-request-id",
    genReqId: (request) => request.headers["x-request-id"]?.toString() || crypto.randomUUID(),
    routerOptions: { maxParamLength: 256 },
    trustProxy: false,
  });

  await app.register(cookie);
  await app.register(cors, {
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["authorization", "content-type", "x-csrf-token", "x-request-id"],
    origin(origin, callback) {
      if (origin === undefined || dependencies.allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
  });
  await app.register(helmet, {
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "https://cdn.discordapp.com"],
        connectSrc: ["'self'", ...dependencies.allowedOrigins],
        fontSrc: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: dependencies.secureCookies ? [] : null,
      },
    },
  });
  await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: "1 minute",
    keyGenerator: (request) => {
      const credential =
        request.headers.authorization ?? request.headers.cookie ?? request.ip ?? "anonymous";
      const guildId =
        request.url.match(/^\/v1\/guilds\/([0-9]{2,20})(?:\/|$)/u)?.[1] ??
        request.url.match(/^\/v1\/public\/guilds\/([0-9]{2,20})(?:\/|$)/u)?.[1] ??
        "";
      return sha256(`${String(credential)}:${guildId}`);
    },
    errorResponseBuilder: (request, context) => ({
      error: {
        code: "rate_limited",
        message: `Try again after ${Math.ceil(context.ttl / 1_000)} seconds.`,
        requestId: request.id,
      },
    }),
  });
  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "OpenBotia API",
        version: "1.0.0",
        description:
          "Versioned dashboard and developer API generated from the registered Fastify routes.",
      },
      servers: [{ url: dependencies.publicBaseUrl }],
      components: {
        securitySchemes: {
          sessionCookie: {
            type: "apiKey",
            in: "cookie",
            name: "__Host-openbotia_session",
          },
          bearerKey: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "OpenBotia server API key",
          },
          csrfToken: {
            type: "apiKey",
            in: "header",
            name: "x-csrf-token",
          },
        },
      },
      tags: [
        { name: "Health" },
        { name: "Authentication" },
        { name: "Manifest" },
        { name: "Commands" },
        { name: "Dashboard" },
        { name: "Settings" },
        { name: "Audit" },
        { name: "Tickets" },
        { name: "Giveaways" },
        { name: "Developer API" },
        { name: "Status" },
        { name: "Setup" },
      ],
    },
  });

  registerAuthorization(app, dependencies);
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("x-request-id", request.id);
    if (request.principal && !reply.getHeader("cache-control")) {
      reply.header("cache-control", "no-store");
    }
    return payload;
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ApiHttpError) {
      if (error.statusCode >= 500) {
        request.log.error({ error: error.cause, code: error.code }, "API request failed.");
      }
      return reply.status(error.statusCode).send(problem(error, request.id));
    }
    if (error instanceof SettingValidationError) {
      const validation = new ApiHttpError(422, "validation_failed", error.message, {
        field: "value",
      });
      return reply.status(422).send(problem(validation, request.id));
    }
    if (error.validation !== undefined || error.code === "FST_ERR_VALIDATION") {
      const validation = new ApiHttpError(
        422,
        "validation_failed",
        "The request did not match the route contract.",
      );
      return reply.status(422).send(problem(validation, request.id));
    }
    if (error.statusCode === 429) {
      const rateLimited = new ApiHttpError(
        429,
        "rate_limited",
        "Too many requests. Try again later.",
      );
      return reply.status(429).send(problem(rateLimited, request.id));
    }
    request.log.error(
      { error: error.message, stack: error.stack, code: error.code },
      "Unhandled API error.",
    );
    const internal = new ApiHttpError(500, "internal_error", "Internal error.", { expose: false });
    return reply.status(500).send(problem(internal, request.id));
  });
  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({
      error: {
        code: "route_not_found",
        message: "The requested API route does not exist.",
        requestId: request.id,
      },
    }),
  );

  await registerPublicRoutes(app, dependencies);
  await registerAuthRoutes(app, dependencies);
  await registerDashboardRoutes(app, dependencies);
  await registerDeveloperRoutes(app, dependencies);

  return app;
}
