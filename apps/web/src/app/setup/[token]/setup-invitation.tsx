"use client";

import { useEffect, useState } from "react";

import type { SetupInvitation } from "@openbotia/sdk";

import { ErrorPanel, LoadingPanel } from "../../../components/api-state";
import { createClient, errorMessage } from "../../../lib/api";

export function SetupInvitationPage({ token }: { token: string }) {
  const [invitation, setInvitation] = useState<SetupInvitation>();
  const [authenticated, setAuthenticated] = useState<boolean>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    try {
      const client = createClient();
      void client
        .session(controller.signal)
        .then(async (session) => {
          setAuthenticated(session.authenticated);
          if (session.authenticated) {
            setInvitation(await client.setupInvitation(token, controller.signal));
          }
        })
        .catch((caught: unknown) => setError(errorMessage(caught)));
    } catch (caught) {
      setError(errorMessage(caught));
    }
    return () => controller.abort();
  }, [token]);

  if (error) {
    return <ErrorPanel message={error} />;
  }
  if (authenticated === false) {
    const apiUrl = process.env["NEXT_PUBLIC_API_URL"];
    return (
      <div className="panel stack">
        <h2>Discord sign-in required</h2>
        <p>
          This setup link is tied to one owner and remains invalid for any other signed-in account.
        </p>
        {apiUrl ? (
          <a
            className="button button--primary"
            href={`${apiUrl}/v1/auth/discord?return_to=${encodeURIComponent(`/setup/${token}`)}`}
          >
            Sign in with Discord
          </a>
        ) : (
          <p className="notice">The OAuth API is not configured.</p>
        )}
      </div>
    );
  }
  if (!invitation) {
    return <LoadingPanel label="Validating the one-use owner-bound invitation…" />;
  }
  return (
    <section className="panel stack">
      <p className="eyebrow">Expires {new Date(invitation.expiresAt).toLocaleString()}</p>
      <h2>{invitation.guildName}</h2>
      {invitation.completed ? (
        <p className="notice notice--success">This setup invitation has already been used.</p>
      ) : (
        <>
          <ol className="stack">
            {invitation.steps.map((step) => (
              <li className="card" key={step.id}>
                <h3>{step.title}</h3>
                <p className="muted">{step.description}</p>
                <p className="muted">{step.required ? "Required" : "Optional"}</p>
              </li>
            ))}
          </ol>
          <p className="notice">
            Applying a setup preset requires the setup transaction service. This shell never reports
            that channels, roles or settings were created when that service is unavailable.
          </p>
        </>
      )}
    </section>
  );
}
