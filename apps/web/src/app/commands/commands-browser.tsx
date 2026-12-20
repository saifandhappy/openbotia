"use client";

import { useEffect, useMemo, useState } from "react";

import type { WebCommand } from "@openbotia/sdk";

import { ErrorPanel, LoadingPanel } from "../../components/api-state";
import { createClient, errorMessage } from "../../lib/api";

const PAGE_SIZE = 24;

export function CommandsBrowser() {
  const [commands, setCommands] = useState<WebCommand[]>([]);
  const [query, setQuery] = useState("");
  const [permission, setPermission] = useState("");
  const [transport, setTransport] = useState("all");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    try {
      void createClient()
        .commands(controller.signal)
        .then((entries) => setCommands(entries.sort((a, b) => a.path.localeCompare(b.path))))
        .catch((caught: unknown) => {
          if (!controller.signal.aborted) {
            setError(errorMessage(caught));
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLoading(false);
          }
        });
    } catch (caught) {
      setError(errorMessage(caught));
      setLoading(false);
    }
    return () => controller.abort();
  }, []);

  const permissions = useMemo(
    () => [...new Set(commands.map((command) => command.permission).filter(isString))].sort(),
    [commands],
  );
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return commands.filter((command) => {
      const searchable = [
        command.path,
        command.moduleId,
        command.summary,
        command.description,
        ...command.aliases,
        ...command.arguments.map((argument) => argument.name),
        ...command.flags.map((flag) => flag.name),
      ]
        .join(" ")
        .toLocaleLowerCase();
      return (
        (!term || searchable.includes(term)) &&
        (!permission || command.permission === permission) &&
        (transport === "all" || command.slash)
      );
    });
  }, [commands, permission, query, transport]);

  if (loading) {
    return <LoadingPanel label="Loading commands from the live module manifest…" />;
  }
  if (error) {
    return <ErrorPanel message={error} />;
  }

  return (
    <section className="stack" aria-labelledby="commands-results">
      <form
        className="panel split"
        role="search"
        onSubmit={(event) => event.preventDefault()}
        onChange={() => setVisible(PAGE_SIZE)}
      >
        <div className="field">
          <label htmlFor="command-search">Search commands</label>
          <input
            id="command-search"
            className="search-input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Command, module, alias, or argument"
          />
        </div>
        <div className="split">
          <div className="field">
            <label htmlFor="permission-filter">Permission</label>
            <select
              id="permission-filter"
              value={permission}
              onChange={(event) => setPermission(event.target.value)}
            >
              <option value="">Any permission</option>
              {permissions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="transport-filter">Transport</label>
            <select
              id="transport-filter"
              value={transport}
              onChange={(event) => setTransport(event.target.value)}
            >
              <option value="all">All commands</option>
              <option value="slash">Slash commands</option>
            </select>
          </div>
        </div>
      </form>
      <p className="muted" id="commands-results" aria-live="polite">
        {filtered.length === 0
          ? "No matching commands. Try a different name or clear the filters."
          : filtered.length === 1
            ? "1 matching command."
            : `Showing ${Math.min(visible, filtered.length)} of ${filtered.length} matching commands.`}
      </p>
      <div className="command-grid">
        {filtered.slice(0, visible).map((command) => (
          <article className="command-card" key={command.path}>
            <div className="command-card__top">
              <div>
                <h2>
                  <code>{command.path}</code>
                </h2>
                <p className="muted">{command.summary}</p>
              </div>
              <span className="state-badge state--operational">
                {command.slash ? "slash + prefix" : "prefix"}
              </span>
            </div>
            {command.description !== command.summary ? <p>{command.description}</p> : null}
            {command.aliases.length > 0 ? (
              <p>
                Also available as{" "}
                {command.aliases.map((alias) => (
                  <code key={alias}>{alias}</code>
                ))}
              </p>
            ) : null}
            {command.arguments.length > 0 ? (
              <p>
                <strong>Arguments:</strong>{" "}
                {command.arguments.map((argument) => argument.name).join(", ")}
              </p>
            ) : null}
            {command.permission ? (
              <p className="muted">Permission: {command.permission}</p>
            ) : (
              <p className="muted">No special command permission declared.</p>
            )}
          </article>
        ))}
      </div>
      {visible < filtered.length ? (
        <button className="button" type="button" onClick={() => setVisible(visible + PAGE_SIZE)}>
          Show more commands
        </button>
      ) : null}
    </section>
  );
}

function isString(value: string | undefined): value is string {
  return value !== undefined;
}
