import type { Metadata } from "next";

import { PageHeading } from "../../components/page-heading";
import { CommandsBrowser } from "./commands-browser";

export const metadata: Metadata = {
  title: "Commands",
  description: "Search commands generated from the instance's module manifests.",
};

export default function CommandsPage() {
  return (
    <main className="page-shell" id="main-content">
      <PageHeading eyebrow="Generated index" title="Commands">
        Search the definitions the bot uses, including aliases, arguments and permissions.
      </PageHeading>
      <CommandsBrowser />
    </main>
  );
}
