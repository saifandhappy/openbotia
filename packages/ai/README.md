# @openbotia/ai

Provider-neutral AI primitives for Phase 6. This package does not include a provider
adapter or credential. A feature fails with `AiNotConfiguredError` until an operator
supplies a configured provider.

Policy assumptions:

- AI use is disabled until a server explicitly opts in and receives an AI/provider
  disclosure.
- A member opt-out is applied before context is sent to the provider and is scoped to
  one bot identity.
- Tool calls are proposals. Settings validation and permission checks remain in the
  assistant module, and no provider-facing interface can write settings.
- A single UTC day is the quota/spend window.
- Spend caps require a conservative `estimatedCostMicros`; provider adapters must report
  actual cost from provider usage.
- Tokens, not prompts, are persisted by the usage migration.
