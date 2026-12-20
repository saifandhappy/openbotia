"use client";

import { useEffect, useState } from "react";

import type { PublicLeaderboard } from "@openbotia/sdk";

import { ErrorPanel, LoadingPanel } from "../../../components/api-state";
import { createClient, errorMessage } from "../../../lib/api";

export function Leaderboard({ guildId }: { guildId: string }) {
  const [leaderboard, setLeaderboard] = useState<PublicLeaderboard>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    try {
      void createClient()
        .leaderboard(guildId, controller.signal)
        .then(setLeaderboard)
        .catch((caught: unknown) => setError(errorMessage(caught)));
    } catch (caught) {
      setError(errorMessage(caught));
    }
    return () => controller.abort();
  }, [guildId]);

  if (error) {
    return <ErrorPanel message={error} />;
  }
  if (!leaderboard) {
    return <LoadingPanel label="Loading the server’s published leaderboard…" />;
  }
  return (
    <section className="panel">
      <p className="eyebrow">Updated {new Date(leaderboard.updatedAt).toLocaleString()}</p>
      <h2>{leaderboard.guildName}</h2>
      <p className="muted">
        Member text is untrusted and rendered as text. Public display is controlled by the server
        and can be removed by its privacy setting.
      </p>
      {leaderboard.members.length === 0 ? (
        <p>No members are visible in the current snapshot.</p>
      ) : (
        <ol className="status-list">
          {leaderboard.members.map((member) => (
            <li className="status-row" key={member.memberId}>
              <span>
                <strong>#{member.rank}</strong> {member.displayName}
              </span>
              <span className="muted">
                Level {member.level} · {member.xp.toLocaleString()} XP
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
