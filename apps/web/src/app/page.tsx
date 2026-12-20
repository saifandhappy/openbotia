import Link from "next/link";

export default function HomePage() {
  return (
    <main className="page-shell" id="main-content">
      <section className="hero" aria-labelledby="hero-title">
        <div>
          <p className="eyebrow">One definition · every surface</p>
          <h1 id="hero-title">Run a calmer Discord community.</h1>
          <p className="lede">
            OpenBotia turns module manifests into commands, settings, audit entries and a dashboard.
            This public surface shows only live, opt-in, operator-owned data.
          </p>
          <div className="actions">
            <Link className="button button--primary" href="/dashboard">
              Open dashboard
            </Link>
            <Link className="button" href="/commands">
              Browse commands
            </Link>
          </div>
        </div>
        <div className="terminal" aria-label="Example generated API response">
          <div className="terminal__bar" aria-hidden="true">
            <span className="terminal__dot" />
            <span className="terminal__dot" />
            <span className="terminal__dot" />
          </div>
          <pre>{`GET /v1/manifest
schemaVersion: 1
surfaces:
  - discord commands
  - generated forms
  - public command index
  - OpenAPI

authorization: checked for every protected route
data: supplied by this instance, never invented`}</pre>
        </div>
      </section>
      <section className="stack--wide" aria-labelledby="platform-title">
        <h2 id="platform-title">A web platform with visible boundaries</h2>
        <div className="card-grid">
          <article className="card">
            <h3>Manifest first</h3>
            <p className="muted">
              Commands and settings come from the same definitions used by the bot. The browser
              receives JSON Schema, never executable code.
            </p>
          </article>
          <article className="card">
            <h3>Tenant aware</h3>
            <p className="muted">
              Every server request is authorized independently. A dashboard session is never a
              source of trust for another guild.
            </p>
          </article>
          <article className="card">
            <h3>Honest status</h3>
            <p className="muted">
              Missing adapters remain unavailable. The site does not turn configuration gaps into
              green check marks or fabricated metrics.
            </p>
          </article>
        </div>
      </section>
    </main>
  );
}
