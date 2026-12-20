import type { HealthResponse, ServiceState, StatusComponent, StatusSnapshot } from "@openbotia/sdk";

import type { ApiDependencies, StatusService } from "../domain.js";

interface StatusServiceOptions {
  databaseCheck?: () => Promise<boolean>;
  dependencies: Pick<
    ApiDependencies,
    "sessionStore" | "guildAuthorizer" | "settings" | "tickets" | "giveaways"
  >;
}

export class ProductionStatusService implements StatusService {
  private readonly options: StatusServiceOptions;

  constructor(options: StatusServiceOptions) {
    this.options = options;
  }

  async snapshot(): Promise<StatusSnapshot> {
    const ready = await this.ready();
    const components: StatusComponent[] = [
      healthComponent("api", "API", ready.checks.api),
      healthComponent("database", "Database", ready.checks.database),
      healthComponent("sessions", "Sessions", ready.checks.sessions),
      {
        id: "discord",
        name: "Discord",
        state: this.options.dependencies.guildAuthorizer.available
          ? "operational"
          : "not_configured",
      },
      {
        id: "settings",
        name: "Settings",
        state: this.options.dependencies.settings.available ? "operational" : "not_configured",
      },
      {
        id: "tickets",
        name: "Tickets",
        state: this.options.dependencies.tickets.available ? "operational" : "not_configured",
      },
      {
        id: "giveaways",
        name: "Giveaways",
        state: this.options.dependencies.giveaways.available ? "operational" : "not_configured",
      },
    ];
    return {
      state: aggregateState(components),
      updatedAt: ready.observedAt,
      components,
      incidents: [],
    };
  }

  async ready(): Promise<HealthResponse> {
    const observedAt = new Date().toISOString();
    const database = await this.databaseState();
    const sessions =
      this.options.dependencies.sessionStore.mode === "persistent"
        ? ("ok" as const)
        : this.options.dependencies.sessionStore.mode === "memory"
          ? ("degraded" as const)
          : ("unavailable" as const);
    const status =
      database === "unavailable" || sessions === "unavailable"
        ? "unavailable"
        : database === "degraded" || sessions === "degraded"
          ? "degraded"
          : "ok";
    return {
      status,
      checks: { api: "ok", database, sessions },
      observedAt,
    };
  }

  private async databaseState(): Promise<"ok" | "degraded" | "unavailable"> {
    if (!this.options.databaseCheck) {
      return "unavailable";
    }
    try {
      return (await this.options.databaseCheck()) ? "ok" : "degraded";
    } catch {
      return "unavailable";
    }
  }
}

function healthComponent(
  id: string,
  name: string,
  state: "ok" | "degraded" | "unavailable",
): StatusComponent {
  const mapped: ServiceState =
    state === "ok" ? "operational" : state === "degraded" ? "degraded" : "major_outage";
  return { id, name, state: mapped };
}

function aggregateState(components: readonly StatusComponent[]): ServiceState {
  if (components.some((component) => component.state === "major_outage")) {
    return "partial_outage";
  }
  if (components.some((component) => component.state === "degraded")) {
    return "degraded";
  }
  return "operational";
}
