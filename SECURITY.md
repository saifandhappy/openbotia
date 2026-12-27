# Security Policy

## Reporting a vulnerability

Please report security vulnerabilities privately through GitHub's private vulnerability reporting:

1. Open the repository's **Security** tab at <https://github.com/saifandhappy/openbotia/security>.
2. Click **Report a vulnerability** and fill in the advisory form.

Do not open a public issue, pull request or discussion for a vulnerability, and do not share exploit details publicly before a fix is available. Public issues are visible to everyone and can put self-hosted deployments at risk.

Please include as much of the following as you can:

- the affected component (bot, API, web dashboard, token vault, OAuth or a shared package or module) and the commit or version you tested;
- a description of the vulnerability and its impact;
- steps to reproduce, or a minimal proof of concept;
- any suggested fix or mitigation;
- how you would like to be credited.

Use test data only. Never include real Discord tokens, OAuth tokens, session cookies, `TOKEN_VAULT_KEY` values, database passwords or other secrets in a report.

## Scope

Security reports are especially welcome for:

- **Bot** (`apps/bot`, `packages/discord` and module command and event handlers) — permission checks, command parsing, moderation actions, event handling and anything that could let a member escalate privileges or make the bot act on another server's behalf.
- **API** (`apps/api`) — authentication and authorization, session handling, CSRF protection, rate limiting, input validation, route access control and error handling.
- **Web dashboard** (`apps/web`, `packages/sdk`, `packages/web`) — session and guild authorization, content security policy, XSS, CSRF, open redirects, embedding and any client-side exposure of secrets or other users' data.
- **Token vault** (`apps/api/src/security/crypto.ts`) — encryption, key handling and integrity of stored OAuth tokens (`AesGcmTokenVault`).
- **OAuth** (`apps/api/src/security/oauth.ts`, `apps/api/src/security/session.ts`, `apps/api/src/security/stores.ts`, `apps/api/src/security/authorize.ts`, `apps/api/src/routes/auth.ts`) — authorization code flow, PKCE, state handling, redirect validation, token refresh, session fixation and logout.

Shared code in `packages/` and `modules/` that affects these areas is in scope as well.

The following are generally out of scope:

- vulnerabilities in Discord, PostgreSQL, Redis or other third-party services and dependencies (report those to the upstream project; if OpenBotia's use of a dependency makes the issue exploitable, we still want to hear about it);
- issues that require a misconfigured self-hosted deployment, such as a leaked `.env` file, a weak `POSTGRES_PASSWORD`, a missing or shared `TOKEN_VAULT_KEY`, or an operator exposing the API or dashboard without TLS;
- social engineering, spam or physical attacks;
- reports produced only by automated scanners without a concrete impact or reproduction.

## What to expect

We review reports in the GitHub advisory thread and will work with you on a fix and coordinated disclosure. We will credit the reporter in the published advisory unless you prefer to remain anonymous.

## Supported versions

OpenBotia is under active development (`0.0.1`). Security fixes are made on the `main` branch; there are no maintained release branches yet. Test against the latest commit on `main` when reporting an issue.
