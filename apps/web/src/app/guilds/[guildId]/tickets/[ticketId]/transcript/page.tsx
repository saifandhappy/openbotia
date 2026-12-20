import type { Metadata } from "next";

import { PageHeading } from "../../../../../../components/page-heading";
import { TranscriptView } from "./transcript";

export const metadata: Metadata = {
  title: "Ticket transcript",
  robots: { index: false, follow: false },
};

export default async function TranscriptPage({
  params,
}: {
  params: Promise<{ guildId: string; ticketId: string }>;
}) {
  const { guildId, ticketId } = await params;
  return (
    <main className="page-shell" id="main-content">
      <PageHeading eyebrow="Private ticket record" title={`Ticket ${ticketId}`}>
        Access is checked for every request. This address alone never grants access.
      </PageHeading>
      <TranscriptView guildId={guildId} ticketId={ticketId} />
    </main>
  );
}
