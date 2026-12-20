import type { FastifyRequest } from "fastify";

import type { SessionUser } from "@openbotia/sdk";

import type { ApiDependencies, SessionPrincipal, SessionRecord, SessionTokens } from "../domain.js";
import { unauthenticated } from "../errors.js";

export const SESSION_COOKIE = "__Host-openbotia_session";
export const OAUTH_FLOW_COOKIE = "__Host-openbotia_oauth";

export async function readSession(
  request: FastifyRequest,
  dependencies: ApiDependencies,
): Promise<SessionPrincipal | undefined> {
  const id = request.cookies[SESSION_COOKIE];
  if (!id) {
    return undefined;
  }
  let record = await dependencies.sessionStore.get(id);
  if (!record) {
    return undefined;
  }
  const now = Date.now();
  if (record.expiresAt <= now || record.lastSeenAt + dependencies.sessionIdleMs <= now) {
    await dependencies.sessionStore.delete(id);
    return undefined;
  }

  let tokens: SessionTokens;
  try {
    tokens = await dependencies.tokenVault.open(record.encryptedTokens);
  } catch {
    await dependencies.sessionStore.delete(id);
    return undefined;
  }
  if (tokens.expiresAt <= now + 60_000) {
    if (!dependencies.oauth) {
      await dependencies.sessionStore.delete(id);
      return undefined;
    }
    try {
      tokens = await dependencies.oauth.refresh(tokens);
    } catch {
      await dependencies.sessionStore.delete(id);
      return undefined;
    }
    record = {
      ...record,
      encryptedTokens: await dependencies.tokenVault.seal(tokens),
      lastAuthenticatedAt: now,
    };
  }

  record = { ...record, lastSeenAt: now };
  await dependencies.sessionStore.save(record);
  return {
    kind: "session",
    user: record.user,
    session: record,
    tokens,
    operator: record.operator,
  };
}

export async function createSession(
  dependencies: ApiDependencies,
  user: SessionUser,
  tokens: SessionTokens,
  operatorIds: ReadonlySet<string>,
): Promise<{ id: string; record: SessionRecord }> {
  if (dependencies.sessionStore.mode === "unavailable") {
    throw new Error("Cannot create an OAuth session without a persistent session store.");
  }
  const now = Date.now();
  const encryptedTokens = await dependencies.tokenVault.seal(tokens);
  return dependencies.sessionStore.create({
    user,
    csrfToken: crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", ""),
    encryptedTokens,
    createdAt: now,
    expiresAt: now + dependencies.sessionLifetimeMs,
    lastSeenAt: now,
    lastAuthenticatedAt: now,
    operator: operatorIds.has(user.id),
  });
}

export function requireSessionPrincipal(principal: unknown): asserts principal is SessionPrincipal {
  if (
    typeof principal !== "object" ||
    principal === null ||
    !("kind" in principal) ||
    principal.kind !== "session"
  ) {
    throw unauthenticated();
  }
}
