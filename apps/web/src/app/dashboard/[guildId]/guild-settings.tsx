"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import type { AuditEntryView, ManifestDocument, OpenBotiaClient } from "@openbotia/sdk";

import { ErrorPanel, LoadingPanel } from "../../../components/api-state";
import { createClient, errorMessage } from "../../../lib/api";

import { SettingEditor } from "./setting-editor";

export function GuildSettings({ guildId }: { guildId: string }) {
  const [client, setClient] = useState<OpenBotiaClient>();
  const [manifest, setManifest] = useState<ManifestDocument>();
  const [audit, setAudit] = useState<AuditEntryView[]>();
  const [error, setError] = useState("");

  const [moduleId, setModuleId] = useState("");

  useEffect(() => {
    function readModule() {
      if (window.location.hash !== "#audit-log") {
        setModuleId(window.location.hash.replace(/^#module-/u, ""));
      }
    }
    readModule();
    window.addEventListener("hashchange", readModule);
    return () => window.removeEventListener("hashchange", readModule);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    try {
      const nextClient = createClient();
      setClient(nextClient);
      void nextClient
        .session(controller.signal)
        .then(async (session) => {
          if (!session.authenticated) {
            throw new Error("Sign in with Discord before opening a server dashboard.");
          }
          const [nextManifest, nextAudit] = await Promise.all([
            nextClient.guildManifest(guildId, controller.signal),
            nextClient.audit(guildId, { signal: controller.signal, limit: 25 }),
          ]);
          setManifest(nextManifest);
          setAudit(nextAudit);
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
  }, [guildId]);

  if (error) {
    return (
      <div className="stack">
        <ErrorPanel message={error} />
        <Link className="button" href="/dashboard">
          Back to servers
        </Link>
      </div>
    );
  }
  if (!client || !manifest || !audit) {
    return <LoadingPanel label="Authorizing this server and loading generated settings…" />;
  }
  const modules = manifest.modules
    .map((module) => ({
      ...module,
      settings: module.settings.filter((setting) => setting.scope === "guild"),
    }))
    .filter((module) => module.settings.length)
    .sort((a, b) => a.name.localeCompare(b.name));
  const selected =
    modules.find((module) => module.id === moduleId) ??
    modules.find((module) => module.id === "info") ??
    modules[0];
  return (
    <div className="stack--wide">
      {selected ? (
        <>
          <nav className="actions" aria-label="Dashboard sections">
            <div className="field">
              <label htmlFor="settings-module">Module</label>
              <select
                id="settings-module"
                value={selected.id}
                onChange={(event) => {
                  window.location.hash = "module-" + event.target.value;
                }}
              >
                {modules.map((module) => (
                  <option value={module.id} key={module.id}>
                    {module.name} ({module.id})
                  </option>
                ))}
              </select>
            </div>
            <a className="button" href="#audit-log">
              Audit log
            </a>
          </nav>
          <section className="stack" id={`module-${selected.id}`}>
            <div>
              <h2>{selected.name}</h2>
              <p>{selected.description}</p>
              <p className="muted">{selected.retention.retention}</p>
            </div>
            <div className="settings-list">
              {selected.settings.map((setting) => (
                <SettingEditor
                  client={client}
                  guildId={guildId}
                  key={setting.key}
                  setting={setting}
                />
              ))}
            </div>
          </section>
        </>
      ) : (
        <p>No server settings are available.</p>
      )}
      <section className="panel" id="audit-log" aria-labelledby="audit-title">
        <h2 id="audit-title">Recent audit entries</h2>
        {audit.length === 0 ? (
          <p className="muted">No settings changes are recorded for this server yet.</p>
        ) : (
          <div className="stack">
            {audit.map((entry) => (
              <article className="card" key={entry.id}>
                <div className="command-card__top">
                  <h3>{entry.settingKey}</h3>
                  <time dateTime={entry.createdAt}>
                    {new Date(entry.createdAt).toLocaleString()}
                  </time>
                </div>
                <p className="muted">
                  {entry.actor.kind} {entry.actor.id} via {entry.source}
                </p>
                <p>
                  {JSON.stringify(entry.oldValue)} → {JSON.stringify(entry.newValue)}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
