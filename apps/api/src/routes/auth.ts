import type { FastifyInstance } from "fastify";

import type { ApiDependencies } from "../domain.js";
import { ApiHttpError, unavailable } from "../errors.js";
import {
  oauthCallbackSchema,
  oauthStartQuerySchema,
  parseInput,
  publicProblemSchema,
} from "../schemas.js";
import { constantTimeEqual, randomToken, sha256 } from "../security/crypto.js";
import {
  createSession,
  OAUTH_FLOW_COOKIE,
  readSession,
  SESSION_COOKIE,
} from "../security/session.js";

const FLOW_TTL_MS = 10 * 60_000;

export async function registerAuthRoutes(
  app: FastifyInstance,
  dependencies: ApiDependencies,
): Promise<void> {
  app.get(
    "/v1/auth/discord",
    {
      config: {
        authorization: { kind: "public" },
        rateLimit: { max: 30, timeWindow: "1 minute" },
      },
      schema: {
        operationId: "startDiscordOAuth",
        tags: ["Authentication"],
        summary: "Start Discord OAuth with one-time state and PKCE.",
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: { return_to: { type: "string", maxLength: 500 } },
        },
        response: {
          302: { type: "null" },
          503: publicProblemSchema,
        },
      },
    },
    async (request, reply) => {
      if (!dependencies.oauth || dependencies.sessionStore.mode === "unavailable") {
        throw unavailable("Discord sign-in");
      }
      const query = parseInput(oauthStartQuerySchema, request.query);
      const state = randomToken();
      const verifier = randomToken(64);
      const flowId = await dependencies.oauthFlowStore.create({
        stateHash: sha256(state),
        verifier,
        redirectPath: query.return_to ?? "/dashboard",
        createdAt: Date.now(),
        expiresAt: Date.now() + FLOW_TTL_MS,
      });
      const callbackUrl = new URL(
        "/v1/auth/discord/callback",
        dependencies.publicBaseUrl,
      ).toString();
      const authorizationUrl = dependencies.oauth.createAuthorizationUrl({
        state,
        challenge: sha256(verifier),
        callbackUrl,
      });
      reply.setCookie(OAUTH_FLOW_COOKIE, flowId, {
        path: "/",
        httpOnly: true,
        secure: dependencies.secureCookies,
        sameSite: "lax",
        maxAge: FLOW_TTL_MS / 1_000,
      });
      return reply.redirect(authorizationUrl.toString(), 302);
    },
  );

  app.get(
    "/v1/auth/discord/callback",
    {
      config: {
        authorization: { kind: "public" },
        rateLimit: { max: 30, timeWindow: "1 minute" },
      },
      schema: {
        operationId: "finishDiscordOAuth",
        tags: ["Authentication"],
        summary: "Finish Discord OAuth, rotate the session and set a secure cookie.",
        querystring: {
          type: "object",
          additionalProperties: false,
          required: ["code", "state"],
          properties: {
            code: { type: "string", maxLength: 2_048 },
            state: { type: "string", maxLength: 256 },
          },
        },
        response: {
          302: { type: "null" },
          400: publicProblemSchema,
          502: publicProblemSchema,
          503: publicProblemSchema,
        },
      },
    },
    async (request, reply) => {
      if (!dependencies.oauth) {
        throw unavailable("Discord sign-in");
      }
      const input = parseInput(oauthCallbackSchema, request.query);
      const flowId = request.cookies[OAUTH_FLOW_COOKIE];
      const flow = flowId ? await dependencies.oauthFlowStore.consume(flowId) : undefined;
      reply.clearCookie(OAUTH_FLOW_COOKIE, {
        path: "/",
        secure: dependencies.secureCookies,
        httpOnly: true,
        sameSite: "lax",
      });
      if (!flow || !constantTimeEqual(flow.stateHash, sha256(input.state))) {
        throw new ApiHttpError(
          400,
          "oauth_state_invalid",
          "The Discord sign-in state is missing, expired or invalid.",
        );
      }
      const callbackUrl = new URL(
        "/v1/auth/discord/callback",
        dependencies.publicBaseUrl,
      ).toString();
      const tokens = await dependencies.oauth.exchangeCode(input.code, callbackUrl, flow.verifier);
      const user = await dependencies.oauth.user(tokens.accessToken);

      const previousSession = request.cookies[SESSION_COOKIE];
      if (previousSession) {
        await dependencies.sessionStore.delete(previousSession);
      }
      const session = await createSession(dependencies, user, tokens, dependencies.operatorUserIds);
      reply.setCookie(SESSION_COOKIE, session.id, {
        path: "/",
        httpOnly: true,
        secure: dependencies.secureCookies,
        sameSite: "lax",
        maxAge: dependencies.sessionLifetimeMs / 1_000,
      });
      const redirect = new URL(flow.redirectPath, dependencies.webBaseUrl);
      if (redirect.origin !== new URL(dependencies.webBaseUrl).origin) {
        throw new ApiHttpError(500, "redirect_invalid", "The post-login redirect is invalid.", {
          expose: false,
        });
      }
      return reply.redirect(redirect.toString(), 303);
    },
  );

  app.get(
    "/v1/auth/session",
    {
      config: { authorization: { kind: "public" } },
      schema: {
        operationId: "getSession",
        tags: ["Authentication"],
        summary: "Read the current session and obtain its CSRF token.",
        response: { 200: { type: "object", additionalProperties: true } },
      },
    },
    async (request) => {
      const session = await readSession(request, dependencies);
      if (!session) {
        return { authenticated: false, operator: false } as const;
      }
      return {
        authenticated: true,
        user: session.user,
        csrfToken: session.session.csrfToken,
        expiresAt: new Date(session.session.expiresAt).toISOString(),
        operator: session.operator,
      } as const;
    },
  );

  app.get(
    "/v1/me/guilds",
    {
      config: {
        authorization: { kind: "session" },
        rateLimit: { max: 30, timeWindow: "1 minute" },
      },
      schema: {
        operationId: "listManageableGuilds",
        tags: ["Authentication"],
        summary: "List the Discord servers available to the signed-in user.",
        security: [{ sessionCookie: [] }],
        response: {
          200: {
            type: "array",
            items: { type: "object", additionalProperties: true },
          },
          401: publicProblemSchema,
        },
      },
    },
    async (request) => {
      if (request.principal?.kind !== "session") {
        throw new ApiHttpError(401, "authentication_required", "A Discord session is required.");
      }
      return (
        await dependencies.guildAuthorizer.guilds(request.principal.tokens.accessToken)
      ).filter((guild) => guild.owner || guild.permissions.includes("manage_server"));
    },
  );

  app.post(
    "/v1/auth/logout",
    {
      config: { authorization: { kind: "session" } },
      schema: {
        operationId: "logout",
        tags: ["Authentication"],
        summary: "Delete the server-side session.",
        security: [{ sessionCookie: [], csrfToken: [] }],
        body: { type: "object", additionalProperties: false, properties: {} },
        response: { 204: { type: "null" }, 401: publicProblemSchema },
      },
    },
    async (request, reply) => {
      const id = request.cookies[SESSION_COOKIE];
      if (id) {
        await dependencies.sessionStore.delete(id);
      }
      reply.clearCookie(SESSION_COOKIE, {
        path: "/",
        secure: dependencies.secureCookies,
        httpOnly: true,
        sameSite: "lax",
      });
      return reply.status(204).send();
    },
  );
}
