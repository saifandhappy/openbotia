# OpenBotia Helm chart

This chart keeps the single-worker default small and makes clustered components
opt-in. It deploys only workers that exist in this repository:

- one bot Deployment, or a static shard-assigned bot StatefulSet in cluster mode;
- an optional job-worker Deployment and job-worker HPA;
- a forward-only migration hook;
- an optional post-rollout readiness verifier and Helm test pod;
- optional PodDisruptionBudgets and NetworkPolicy.

PostgreSQL, Redis and other high-scale services remain operator-managed. The
chart never supplies connection strings or bot credentials.

## Secrets

Create a Kubernetes Secret separately and set `secrets.existingSecret`. Its keys
must be `DATABASE_URL`, `REDIS_URL` and, for a gateway worker,
`DISCORD_TOKEN`. `secrets.create` is available for controlled automation, but
its values must be injected at install time from a protected values source. The
checked-in values intentionally contain only empty strings.

For read replicas, add `DATABASE_READ_REPLICA_URL` to the same Secret and enable
`database.readReplica.enabled`. The application must use that connection for
read-only workloads; the chart only injects the value.

## Cluster mode

```sh
helm upgrade --install openbotia deploy/helm/openbotia \
  --values deploy/helm/openbotia/examples/cluster-values.yaml
```

Cluster mode requires `workers <= shards`. Every StatefulSet pod derives its
ordinal, exports `OPENBOTIA_SHARD_WORKER_INDEX`, and owns a contiguous shard
range calculated by `@openbotia/cluster`. Only ordinal zero may register slash
commands. Bot autoscaling is deliberately absent because arbitrary replica
scaling cannot reassign Discord shards safely.

The current bot entry point does not yet consume `@openbotia/cluster`; wiring it
to the Discord client is listed as remaining root integration.

## Staged rolling upgrade

The hook migrates the schema before an upgrade changes worker pods. Use a
StatefulSet partition to promote only a canary subset:

1. Set `bot.cluster.rollout.partition` to `workers - canaryWorkers`.
2. Confirm shard and error-rate metrics.
3. Lower the partition in batches to the next value in the rollout plan.
4. Finish at partition zero; keep the migration compatibility window until all
   old pods are gone.

`upgrade.verify.enabled` adds a post-install/post-upgrade readiness Job. For the
initial install, the migration hook runs post-install; existing bot code performs
its startup migration under the migration lock. For upgrades, the hook runs
before regular workloads update.

## Generated-asset checks

Run:

```sh
node --test deploy/helm/test/assets.test.mjs
```

When Helm is available, also run:

```sh
helm lint deploy/helm/openbotia
helm template openbotia deploy/helm/openbotia --set secrets.existingSecret=runtime
```
