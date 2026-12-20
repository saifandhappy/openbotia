import type { Metadata } from "next";

import { PageHeading } from "../../../components/page-heading";
import { GuildSettings } from "./guild-settings";

export const metadata: Metadata = {
  title: "Server settings",
  robots: { index: false, follow: false },
};

export default async function GuildDashboardPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  return (
    <main className="page-shell" id="main-content">
      <PageHeading eyebrow={`Server ${guildId}`} title="Server settings">
        Choose a module to edit its settings or review recent changes in the audit log.
      </PageHeading>
      <GuildSettings guildId={guildId} />
    </main>
  );
}
