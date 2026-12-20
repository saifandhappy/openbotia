"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import type { GuildSummary, OpenBotiaClient, SessionResponse } from "@openbotia/sdk";

import { ErrorPanel, LoadingPanel } from "../../components/api-state";
import { createClient, errorMessage } from "../../lib/api";

export function DashboardHome() {
  const [session, setSession] = useState<SessionResponse>();
  const [guilds, setGuilds] = useState<GuildSummary[]>();
  const [client, setClient] = useState<OpenBotiaClient>();
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    try {
      const nextClient = createClient();
      setClient(nextClient);
      void nextClient
        .session(controller.signal)
        .then(async (nextSession) => {
          setSession(nextSession);
          if (nextSession.authenticated) {
            setGuilds(await nextClient.guilds(controller.signal));
          }
        })
        .catch((caught: unknown) => {
          if (!controller.signal.aborted) {
            setError(errorMessage(caught));
          }
        });
    } catch (caught) {
      setError(errorMessage(caught));
    }
    return () => controller.abort();
  }, []);

  async function logout(): Promise<void> {
    if (!client) {
      return;
    }
    setSigningOut(true);
    try {
      await client.logout();
      setSession({ authenticated: false, operator: false });
      setGuilds(undefined);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSigningOut(false);
    }
  }

  if (error) {
    return <ErrorPanel message={error} />;
  }
  if (!session) {
    return <LoadingPanel label="Checking the server-side Discord session…" />;
  }
  if (!session.authenticated || !session.user) {
    const apiUrl = process.env["NEXT_PUBLIC_API_URL"];
    return (
      <section className="panel stack">
        <h2>Sign in with Discord</h2>
        <p className="muted">
          OpenBotia requests identity and server-list scopes only. Manage Server is checked again
          for each protected request.
        </p>
        {apiUrl ? (
          <a className="button button--primary" href={`${apiUrl}/v1/auth/discord`}>
            Continue with Discord
          </a>
        ) : (
          <p className="notice">Discord sign-in is unavailable until NEXT_PUBLIC_API_URL is set.</p>
        )}
      </section>
    );
  }

  return (
    <section className="stack--wide" aria-labelledby="server-list-title">
      <div className="panel command-card__top">
        <div>
          <p className="eyebrow">Signed in</p>
          <h2 id="server-list-title">{session.user.displayName}</h2>
          <p className="muted">Only servers with Manage Server or ownership are listed.</p>
        </div>
        <button className="button" type="button" onClick={logout} disabled={signingOut}>
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>
      {!guilds ? (
        <LoadingPanel label="Checking live Discord server permissions…" />
      ) : guilds.length === 0 ? (
        <div className="notice">
          No manageable OpenBotia servers were returned. Invite the bot from the configured instance
          invite flow before opening one here.
        </div>
      ) : (
        <div className="card-grid">
          {guilds.map((guild) => (
            <article className="card" key={guild.id}>
              <p className="eyebrow">{guild.owner ? "Owner" : "Manage Server"}</p>
              <h3>{guild.name}</h3>
              <p className="muted">{guild.id}</p>
              <Link className="button" href={`/dashboard/${guild.id}`}>
                Configure
              </Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
