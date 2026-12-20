"use client";

import { useEffect, useState } from "react";

import type { TicketTranscript } from "@openbotia/sdk";

import { ErrorPanel, LoadingPanel } from "../../../../../../components/api-state";
import { createClient, errorMessage } from "../../../../../../lib/api";

export function TranscriptView({ guildId, ticketId }: { guildId: string; ticketId: string }) {
  const [transcript, setTranscript] = useState<TicketTranscript>();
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
            setTranscript(await client.transcript(guildId, ticketId));
          }
        })
        .catch((caught: unknown) => setError(errorMessage(caught)));
    } catch (caught) {
      setError(errorMessage(caught));
    }
    return () => controller.abort();
  }, [guildId, ticketId]);

  if (error) {
    return <ErrorPanel message={error} />;
  }
  if (authenticated === false) {
    const apiUrl = process.env["NEXT_PUBLIC_API_URL"];
    return (
      <div className="notice">
        Sign in with Discord to check ticket-participant or staff access.
        {apiUrl ? (
          <a
            className="button"
            href={`${apiUrl}/v1/auth/discord?return_to=${encodeURIComponent(
              `/guilds/${guildId}/tickets/${ticketId}/transcript`,
            )}`}
          >
            Sign in
          </a>
        ) : (
          " The OAuth API is not configured."
        )}
      </div>
    );
  }
  if (!transcript) {
    return <LoadingPanel label="Checking ticket access and loading the private transcript…" />;
  }
  return (
    <section className="panel stack">
      <p className="muted">
        Generated {new Date(transcript.generatedAt).toLocaleString()}. This view omits staff-only
        notes by contract.
      </p>
      {transcript.messages.length === 0 ? (
        <p>No messages are present in the authorized transcript.</p>
      ) : (
        transcript.messages.map((message) => (
          <article className="card" key={message.id}>
            <div className="command-card__top">
              <h2>{message.authorName}</h2>
              <time dateTime={message.createdAt}>
                {new Date(message.createdAt).toLocaleString()}
              </time>
            </div>
            <p>{message.content}</p>
            {message.attachments.length > 0 ? (
              <ul>
                {message.attachments.map((attachment) => (
                  <li key={`${message.id}:${attachment.name}:${attachment.url}`}>
                    <a href={attachment.url}>{attachment.name}</a>
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ))
      )}
    </section>
  );
}
