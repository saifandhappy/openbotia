import type { Metadata } from "next";

import { PageHeading } from "../../components/page-heading";
import { EmbedBuilder } from "./builder";

export const metadata: Metadata = {
  title: "Embed builder",
  description: "Build, validate and copy a Discord message locally in the browser.",
};

export default function EmbedBuilderPage() {
  return (
    <main className="page-shell" id="main-content">
      <PageHeading eyebrow="Public tool" title="Embed builder">
        A local-only visual draft with generated Discord JSON, length checks and no auto-send.
      </PageHeading>
      <EmbedBuilder />
    </main>
  );
}
