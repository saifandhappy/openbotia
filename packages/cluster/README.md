# Cluster configuration

`@openbotia/cluster` contains deployment-independent shard assignment and staged
rollout calculations. It uses no in-memory worker discovery: every worker derives
its shard range from explicit inputs.

The Helm chart supplies these environment variables in cluster mode:

- `OPENBOTIA_CLUSTER_ENABLED`
- `OPENBOTIA_SHARD_COUNT`
- `OPENBOTIA_SHARD_WORKER_COUNT`
- `OPENBOTIA_SHARD_WORKER_INDEX`

A worker index is set from its StatefulSet ordinal. A one-process deployment
defaults to one shard and does not require cluster configuration.
