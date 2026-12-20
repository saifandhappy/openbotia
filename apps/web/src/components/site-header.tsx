"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const THEMES = ["dark", "light", "contrast"] as const;
type Theme = (typeof THEMES)[number];

export function SiteHeader() {
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    const saved = localStorage.getItem("openbotia:theme");
    if (saved && THEMES.includes(saved as Theme)) {
      setTheme(saved as Theme);
      document.documentElement.dataset["theme"] = saved;
    }
  }, []);

  function nextTheme(): void {
    const index = THEMES.indexOf(theme);
    const next = THEMES[(index + 1) % THEMES.length] ?? "dark";
    setTheme(next);
    document.documentElement.dataset["theme"] = next;
    localStorage.setItem("openbotia:theme", next);
  }

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link className="brand" href="/" aria-label="OpenBotia home">
          <span className="brand__mark" aria-hidden="true">
            O
          </span>
          OpenBotia
        </Link>
        <nav className="primary-nav" aria-label="Primary navigation">
          <Link href="/commands">Commands</Link>
          <Link href="/docs">Docs</Link>
          <Link href="/embed-builder">Embed builder</Link>
          <Link href="/status">Status</Link>
          <Link href="/dashboard">Dashboard</Link>
          <button className="text-button" type="button" onClick={nextTheme}>
            Theme: {theme}
          </button>
        </nav>
      </div>
    </header>
  );
}
