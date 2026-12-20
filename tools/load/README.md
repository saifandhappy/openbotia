# Load harness

This dependency-free harness generates deterministic Discord-like event traffic
or replays newline-delimited JSON from a staging capture. It measures bounded
backlog, drop rate, achieved events per second and command/event latency.

```powershell
node tools\load\src\cli.mjs --profile profiles\smoke.json
node tools\load\src\cli.mjs --profile profiles\cluster.json `
  --target https://staging.example.invalid/internal/load/events
```

Profile paths are resolved from `tools/load`; replay and report paths are
relative to the current directory. `--token-env NAME` reads an optional bearer
token from the named environment variable; the harness never stores a token.
Use a staging-only endpoint which never forwards the synthetic events to
Discord.

The cluster profile is a configurable 100,000-guild, 176-shard starting point,
not a production claim. The target endpoint must be wired to process load
events in an app-local test-only handler. The report fails when any profile
threshold is exceeded.

Capture files contain one JSON event per line:

```json
{"schemaVersion":1,"kind":"command","shardId":0,"guildId":"1000","command":"info ping"}
{"schemaVersion":1,"kind":"messageCreate","shardId":1,"guildId":"1001"}
```

Redact message/user content before creating captures. The harness validates
event shape but deliberately does not execute Discord or database calls in
local mode.
