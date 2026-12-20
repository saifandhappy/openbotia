import type { Metadata } from "next";

import { PageHeading } from "../../../components/page-heading";
import { SetupInvitationPage } from "./setup-invitation";

export const metadata: Metadata = {
  title: "Server setup",
  robots: { index: false, follow: false },
};

export default async function SetupPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="page-shell" id="main-content">
      <PageHeading eyebrow="One-use invitation" title="Guided setup">
        Nothing is created until a real setup transaction is reviewed and confirmed.
      </PageHeading>
      <SetupInvitationPage token={token} />
    </main>
  );
}
