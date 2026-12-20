import type { Metadata } from "next";
import type { ReactNode } from "react";

import { SiteFooter } from "../components/site-footer";
import { SiteHeader } from "../components/site-header";
import "./globals.css";

// Each response uses the fresh script nonce set by src/proxy.ts.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "OpenBotia",
    template: "%s · OpenBotia",
  },
  description: "Browse Discord bot commands, manage your server and check service status.",
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
