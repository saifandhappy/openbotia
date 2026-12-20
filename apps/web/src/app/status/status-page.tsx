"use client";

import { useEffect, useState } from "react";

import type { StatusSnapshot } from "@openbotia/sdk";

import { ErrorPanel, LoadingPanel } from "../../components/api-state";
import { createClient, errorMessage } from "../../lib/api";

export function LiveStatus() {
  const [status, setStatus] = useState<StatusSnapshot>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    try {
      void createClient()
        .status(controller.signal)
        .then(setStatus)
        .catch((caught: unknown) => setError(errorMessage(caught)))
        .finally(() => undefined);
    } catch (caught) {
      setError(errorMessage(caught));
    }
    return () => controller.abort();
  }, []);

  if (error) {
    return <ErrorPanel message={error} />;
  }
  if (!status) {
    return <LoadingPanel label="Loading the last published status snapshot…" />;
  }
  return (
    <div className="stack--wide">
      <section className="panel" aria-labelledby="overall-status">
        <p className="eyebrow">Last checked {new Date(status.updatedAt).toLocaleString()}</p>
        <h2 id="overall-status">
          Current state:{" "}
          <span className={`state--${status.state}`}>{status.state.replace("_", " ")}</span>
        </h2>
        <p className="muted">
          This page reports only probe results and registered incidents. Host names, dependency
          versions and internal errors are intentionally absent.
        </p>
      </section>
      <section className="panel" aria-labelledby="components-title">
        <h2 id="components-title">Components</h2>
        <ul className="status-list">
          {status.components.map((component) => (
            <li className="status-row" key={component.id}>
              <span>{component.name}</span>
              <span className={`state-badge state--${component.state}`}>
                {component.state.replace("_", " ")}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="panel" aria-labelledby="incidents-title">
        <h2 id="incidents-title">Incidents</h2>
        {status.incidents.length === 0 ? (
          <p className="muted">No published incidents in the current snapshot.</p>
        ) : (
          <div className="stack">
            {status.incidents.map((incident) => (
              <article className="card" key={incident.id}>
                <h3>{incident.title}</h3>
                <p className="muted">
                  {incident.state} · started {new Date(incident.startedAt).toLocaleString()}
                </p>
                {incident.updates.map((update) => (
                  <p key={`${update.at}:${update.message}`}>
                    <time dateTime={update.at}>{new Date(update.at).toLocaleString()}</time>:{" "}
                    {update.message}
                  </p>
                ))}
              </article>
            ))}
          </div>
        )}
        <p className="notice">
          Historical uptime is not fabricated while the monitor and rollup storage are unavailable.
        </p>
      </section>
    </div>
  );
}
