import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeading } from "../../../components/page-heading";

export const metadata: Metadata = {
  title: "Legal template",
  robots: { index: false, follow: false },
};

export default async function LegalPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (kind !== "terms" && kind !== "privacy") {
    notFound();
  }
  const text =
    kind === "terms"
      ? process.env["NEXT_PUBLIC_TERMS_TEXT"]
      : process.env["NEXT_PUBLIC_PRIVACY_TEXT"];
  const title = kind === "terms" ? "Terms template" : "Privacy notice template";
  return (
    <main className="page-shell" id="main-content">
      <PageHeading eyebrow="Operator supplied" title={title}>
        These routes are intentionally not pre-filled with claims about an operator&apos;s service.
      </PageHeading>
      {text ? (
        <article className="panel">
          <p>{text}</p>
        </article>
      ) : (
        <div className="notice notice--error">
          No {kind} text is configured. A production public instance must supply legal text before
          launch.
        </div>
      )}
    </main>
  );
}
