export type HealthStatus = "healthy" | "degraded" | "unhealthy";

export interface HealthCheckResult {
  status: HealthStatus;
  detail?: string;
  durationMs: number;
}

export interface HealthSnapshot {
  status: HealthStatus;
  checks: Readonly<Record<string, HealthCheckResult>>;
  checkedAt: string;
}

export type HealthProbe = () =>
  | Promise<boolean | HealthStatus | Omit<HealthCheckResult, "durationMs">>
  | boolean
  | HealthStatus
  | Omit<HealthCheckResult, "durationMs">;

export class HealthRegistry {
  private readonly probes = new Map<string, HealthProbe>();
  private readonly timeouts = new Map<string, number>();

  register(name: string, probe: HealthProbe, timeoutMs = 5_000): this {
    if (this.probes.has(name)) {
      throw new Error(`Health probe "${name}" is already registered.`);
    }
    this.probes.set(name, probe);
    this.timeouts.set(name, timeoutMs);
    return this;
  }

  async check(now = new Date()): Promise<HealthSnapshot> {
    const entries = await Promise.all(
      [...this.probes].map(
        async ([name, probe]) => [name, await this.runProbe(name, probe)] as const,
      ),
    );
    const checks = Object.fromEntries(entries);
    const statuses = entries.map(([, result]) => result.status);
    const status = statuses.includes("unhealthy")
      ? "unhealthy"
      : statuses.includes("degraded")
        ? "degraded"
        : "healthy";
    return { status, checks, checkedAt: now.toISOString() };
  }

  private async runProbe(name: string, probe: HealthProbe): Promise<HealthCheckResult> {
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const value = await Promise.race([
        Promise.resolve(probe()),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Health probe timed out.")),
            this.timeouts.get(name) ?? 5_000,
          );
        }),
      ]);
      if (typeof value === "boolean" || typeof value === "string") {
        return {
          status: value === true || value === "healthy" ? "healthy" : "unhealthy",
          ...(value === "degraded" ? { status: "degraded" as const } : {}),
          durationMs: Date.now() - started,
        };
      }
      return { ...value, durationMs: Date.now() - started };
    } catch (error) {
      return {
        status: "unhealthy",
        detail: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - started,
      };
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }
}
