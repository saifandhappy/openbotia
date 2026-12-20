import type {
  ApiKeyRecord,
  ApiKeyStore,
  GiveawayService,
  LeaderboardService,
  SettingsService,
  SetupService,
  TicketService,
} from "../domain.js";
import { unavailable } from "../errors.js";

function never<T>(): Promise<T> {
  return Promise.reject(unavailable("This integration"));
}

export class UnavailableSettingsService implements SettingsService {
  readonly available = false;
  manifest() {
    return { schemaVersion: 1 as const, modules: [] };
  }
  read(): Promise<never> {
    return never();
  }
  update(): Promise<never> {
    return never();
  }
  audit(): Promise<readonly unknown[]> {
    return never();
  }
  undo(): Promise<never> {
    return never();
  }
}

export class UnavailableTicketService implements TicketService {
  readonly available = false;
  list(): Promise<never> {
    return never();
  }
  get(): Promise<never> {
    return never();
  }
  transcript(): Promise<never> {
    return never();
  }
  reply(): Promise<never> {
    return never();
  }
  claim(): Promise<never> {
    return never();
  }
  close(): Promise<never> {
    return never();
  }
  reopen(): Promise<never> {
    return never();
  }
}

export class UnavailableGiveawayService implements GiveawayService {
  readonly available = false;
  list(): Promise<never> {
    return never();
  }
  get(): Promise<never> {
    return never();
  }
  entries(): Promise<never> {
    return never();
  }
  create(): Promise<never> {
    return never();
  }
  update(): Promise<never> {
    return never();
  }
  end(): Promise<never> {
    return never();
  }
  reroll(): Promise<never> {
    return never();
  }
  cancel(): Promise<never> {
    return never();
  }
}

export class UnavailableSetupService implements SetupService {
  readonly available = false;
  invitation(): Promise<never> {
    return never();
  }
}

export class UnavailableLeaderboardService implements LeaderboardService {
  readonly available = false;
  page(): Promise<never> {
    return never();
  }
}

export class UnavailableApiKeyStore implements ApiKeyStore {
  readonly available = false;
  findByHash(): Promise<ApiKeyRecord | undefined> {
    return Promise.resolve(undefined);
  }
}
