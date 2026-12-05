import Link from "next/link";

/**
 * The opening-offer bar above the header on public and parent pages. The caller (SiteShell) only renders it while
 * the text is set and today's London date is on or before the offer end date. The whole bar links to /lessons.
 */
export function OfferBanner({ text }: { text: string }) {
  return (
    <aside aria-label="Opening offer" data-testid="offer-banner" className="bg-navy-900 text-white">
      <Link
        href="/lessons"
        className="block px-5 py-2.5 text-center text-small font-semibold underline-offset-4 hover:underline focus-visible:underline"
      >
        {text}
      </Link>
    </aside>
  );
}
