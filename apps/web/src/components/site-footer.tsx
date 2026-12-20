import Link from "next/link";

export function SiteFooter() {
  const sourceUrl = process.env["NEXT_PUBLIC_SOURCE_URL"];
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <p>
          OpenBotia is independently developed. No reference-product branding or assets are used.
        </p>
        <nav aria-label="Footer navigation">
          <Link href="/legal/terms">Terms template</Link>
          <Link href="/legal/privacy">Privacy template</Link>
          {sourceUrl ? <a href={sourceUrl}>Source</a> : <span>Source URL not configured</span>}
        </nav>
      </div>
    </footer>
  );
}
