import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import type { ApiDependencies, AuthorizationPolicy, Principal } from "../domain.js";
import {
  ApiHttpError,
  forbidden,
  tenantNotFound,
  unauthenticated,
  unavailable,
} from "../errors.js";
import { constantTimeEqual, sha256 } from "./crypto.js";
import { readSession, SESSION_COOKIE } from "./session.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function registerAuthorization(app: FastifyInstance, dependencies: ApiDependencies): void {
  app.addHook("preHandler", async (request, reply) => {
    const policy = request.routeOptions.config.authorization;
    if (!policy) {
      throw new ApiHttpError(
        500,
        "route_authorization_missing",
        "The route has no authorization policy.",
        { expose: false },
      );
    }
    if (policy.kind === "public") {
      return;
    }

    const principal = await authenticate(request, dependencies, reply);
    request.principal = principal;
    if (!SAFE_METHODS.has(request.method) && principal.kind === "session") {
      verifyBrowserWrite(request, principal, dependencies);
    }
    if (policy.kind === "operator") {
      requireOperator(principal, dependencies);
      return;
    }
    if (policy.kind === "session") {
      if (principal.kind !== "session") {
        throw forbidden("This route requires a Discord session.");
      }
      return;
    }
    await authorizeTenant(request, principal, policy, dependencies);
  });
}

async function authenticate(
  request: FastifyRequest,
  dependencies: ApiDependencies,
  reply: FastifyReply,
): Promise<Principal> {
  const authorization = readHeader(request.headers.authorization);
  if (authorization) {
    if (!authorization.startsWith("Bearer obk_")) {
      throw unauthenticated();
    }
    const token = authorization.slice("Bearer ".length);
    const record = await dependencies.apiKeys.findByHash(sha256(token));
    if (!record) {
      throw unauthenticated();
    }
    return { kind: "api-key", key: record };
  }
  const session = await readSession(request, dependencies);
  if (!session) {
    if (request.cookies[SESSION_COOKIE]) {
      reply.clearCookie(SESSION_COOKIE, {
        path: "/",
        secure: dependencies.secureCookies,
        httpOnly: true,
        sameSite: "lax",
      });
    }
    throw unauthenticated();
  }
  return session;
}

function verifyBrowserWrite(
  request: FastifyRequest,
  principal: Extract<Principal, { kind: "session" }>,
  dependencies: ApiDependencies,
): void {
  const origin = readHeader(request.headers.origin);
  if (!origin || !dependencies.allowedOrigins.includes(origin)) {
    throw forbidden("The request origin is not allowed.");
  }
  const csrf = readHeader(request.headers["x-csrf-token"]);
  if (!csrf || !constantTimeEqual(csrf, principal.session.csrfToken)) {
    throw new ApiHttpError(403, "csrf_invalid", "The CSRF token is missing or invalid.");
  }
}

function requireOperator(principal: Principal, dependencies: ApiDependencies): void {
  if (principal.kind !== "session" || !principal.operator) {
    throw forbidden("This route requires the OpenBotia operator role.");
  }
  if (principal.session.lastAuthenticatedAt + dependencies.operatorMaxAgeMs <= Date.now()) {
    throw new ApiHttpError(
      403,
      "operator_reauthentication_required",
      "Sign in with Discord again before opening operator controls.",
    );
  }
}

async function authorizeTenant(
  request: FastifyRequest,
  principal: Principal,
  policy: Extract<AuthorizationPolicy, { kind: "tenant" }>,
  dependencies: ApiDependencies,
): Promise<void> {
  const params = request.params as { guildId?: unknown };
  if (typeof params.guildId !== "string" || params.guildId.length === 0) {
    throw tenantNotFound();
  }
  const guildId = params.guildId;

  if (principal.kind === "api-key") {
    if (principal.key.botId !== dependencies.botId || principal.key.guildId !== guildId) {
      throw tenantNotFound();
    }
    if (policy.scope && !principal.key.scopes.includes(policy.scope)) {
      throw forbidden(`This API key lacks the "${policy.scope}" scope.`);
    }
    return;
  }

  if (!dependencies.guildAuthorizer.available) {
    throw unavailable("Discord guild authorization");
  }
  const access = await dependencies.guildAuthorizer.authorize(
    principal.tokens.accessToken,
    guildId,
  );
  if (!access) {
    throw tenantNotFound();
  }
  request.guildAuthorization = access;
  if ((policy.access ?? "manage_server") === "manage_server" && !access.manageServer) {
    throw forbidden("Manage Server is required for this action.");
  }
}

function readHeader(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}
