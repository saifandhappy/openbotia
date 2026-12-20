import type { Metadata } from "next";

import { PageHeading } from "../../../components/page-heading";
import { Leaderboard } from "./leaderboard";

export const metadata: Metadata = {
  title: "Public leaderboard",
  description: "An opt-in server leaderboard published by its staff.",
};

export default async function LeaderboardPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  return (
    <main className="page-shell" id="main-content">
      <PageHeading eyebrow="Server leaderboard" title="Rankings">
        This page is available only when the server has explicitly published its leaderboard.
      </PageHeading>
      <Leaderboard guildId={guildId} />
    </main>
  );
}
