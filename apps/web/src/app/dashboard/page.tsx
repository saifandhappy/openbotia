import type { Metadata } from "next";

import { PageHeading } from "../../components/page-heading";
import { DashboardHome } from "./dashboard-home";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Sign in and configure only the Discord servers you can manage.",
  robots: { index: false, follow: false },
};

export default function DashboardPage() {
  return (
    <main className="page-shell" id="main-content">
      <PageHeading eyebrow="Server controls" title="Dashboard">
        Live authorization, generated settings and an append-only audit trail.
      </PageHeading>
      <DashboardHome />
    </main>
  );
}
