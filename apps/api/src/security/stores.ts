import type { OAuthFlow, OAuthFlowStore, SessionRecord, SessionStore } from "../domain.js";
import { randomToken, sha256 } from "./crypto.js";

export class UnavailableSessionStore implements SessionStore {
  readonly mode = "unavailable" as const;

  create(): Promise<{ id: string; record: SessionRecord }> {
    return Promise.reject(new Error("A persistent session store is not configured."));
  }
  get(): Promise<SessionRecord | undefined> {
    return Promise.resolve(undefined);
  }
  save(): Promise<void> {
    return Promise.reject(new Error("A persistent session store is not configured."));
  }
  delete(): Promise<void> {
    return Promise.resolve();
  }
}

export class UnavailableOAuthFlowStore implements OAuthFlowStore {
  create(): Promise<string> {
    return Promise.reject(new Error("OAuth session storage is not configured."));
  }
  consume(): Promise<OAuthFlow | undefined> {
    return Promise.resolve(undefined);
  }
}

export class MemorySessionStore implements SessionStore {
  readonly mode = "memory" as const;
  private readonly sessions = new Map<string, SessionRecord>();

  async create(
    session: Omit<SessionRecord, "idHash">,
  ): Promise<{ id: string; record: SessionRecord }> {
    const id = randomToken();
    const record = { ...session, idHash: sha256(id) };
    this.sessions.set(record.idHash, structuredClone(record));
    return { id, record };
  }

  async get(id: string): Promise<SessionRecord | undefined> {
    const record = this.sessions.get(sha256(id));
    return record ? structuredClone(record) : undefined;
  }

  async save(record: SessionRecord): Promise<void> {
    this.sessions.set(record.idHash, structuredClone(record));
  }

  async delete(id: string): Promise<void> {
    this.sessions.delete(sha256(id));
  }

  async cleanup(now: number): Promise<void> {
    for (const [key, session] of this.sessions) {
      if (session.expiresAt <= now) {
        this.sessions.delete(key);
      }
    }
  }
}

export class MemoryOAuthFlowStore implements OAuthFlowStore {
  private readonly flows = new Map<string, OAuthFlow>();

  async create(flow: Omit<OAuthFlow, "idHash">): Promise<string> {
    const id = randomToken();
    this.flows.set(sha256(id), { ...flow, idHash: sha256(id) });
    return id;
  }

  async consume(id: string): Promise<OAuthFlow | undefined> {
    const key = sha256(id);
    const flow = this.flows.get(key);
    this.flows.delete(key);
    if (!flow || flow.expiresAt <= Date.now()) {
      return undefined;
    }
    return structuredClone(flow);
  }
}
