import type { ModuleManifest } from "@openbotia/core";

export const foundationJobsManifest: ModuleManifest = {
  id: "foundation-jobs",
  name: { key: "modules.foundation_jobs.name", fallback: "Foundation jobs" },
  description: {
    key: "modules.foundation_jobs.description",
    fallback: "Durable internal worker health and maintenance jobs.",
  },
  defaultEnabled: true,
  retention: {
    category: "job coordination",
    stores: "operational",
    retention: "Completed jobs remain until the maintenance retention policy removes them.",
  },
  jobs: [
    {
      type: "foundation.health-probe",
      queue: "timed",
      maxAttempts: 3,
      description: {
        key: "jobs.foundation.health_probe",
        fallback: "Confirms that a persisted timed job can execute.",
      },
      handler: () => undefined,
    },
  ],
  data: [
    {
      name: "scheduled_jobs",
      purpose: "Durable source of truth for delayed and repeating work.",
      retention: "Until completion, subject to operational retention.",
      scope: "instance",
      onGuildDelete: "retain",
      onUserDelete: "retain",
    },
  ],
};
