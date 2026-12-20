import type { Metadata } from "next";

import { PageHeading } from "../../components/page-heading";
import { LiveStatus } from "./status-page";

export const metadata: Metadata = {
  title: "Status",
  description: "Public health, component state and incidents for this OpenBotia instance.",
};

export default function StatusPage() {
  return (
    <main className="page-shell" id="main-content">
      <PageHeading eyebrow="Public operations" title="Service status">
        Last-recorded component health, with no internal infrastructure details.
      </PageHeading>
      <LiveStatus />
    </main>
  );
}
