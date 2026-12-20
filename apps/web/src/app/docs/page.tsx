import type { Metadata } from "next";
import Link from "next/link";

import { PageHeading } from "../../components/page-heading";

export const metadata: Metadata = {
  title: "Documentation",
  description: "Entry points for generated command and module documentation.",
};

export default function DocsPage() {
  const apiUrl = process.env["NEXT_PUBLIC_API_URL"];
  return (
    <main className="page-shell" id="main-content">
      <PageHeading eyebrow="Build with OpenBotia" title="Documentation">
        The public index is generated from module definitions. Operator guides remain local to each
        deployment until a docs adapter is configured.
      </PageHeading>
      <div className="card-grid">
        <article className="card">
          <h2>Commands</h2>
          <p className="muted">
            Browse usage, arguments, aliases and permissions from the live command manifest.
          </p>
          <Link className="button" href="/commands">
            Open command index
          </Link>
        </article>
        <article className="card">
          <h2>Settings schemas</h2>
          <p className="muted">
            Dashboard forms consume JSON Schema generated from each module&apos;s Zod declaration.
          </p>
          {apiUrl ? (
            <a className="button" href={`${apiUrl}/v1/manifest`}>
              Open generated manifest
            </a>
          ) : (
            <p className="notice">Generated manifest URL is not configured.</p>
          )}
        </article>
        <article className="card">
          <h2>Developer API</h2>
          <p className="muted">
            Versioned routes, error codes and security requirements are exported as OpenAPI.
          </p>
          {apiUrl ? (
            <a className="button" href={`${apiUrl}/v1/openapi.json`}>
              Open OpenAPI JSON
            </a>
          ) : (
            <p className="notice">OpenAPI origin is not configured.</p>
          )}
        </article>
      </div>
    </main>
  );
}
