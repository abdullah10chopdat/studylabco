import type { Metadata } from "next";
import { Logo } from "@/components/site/Logo";
import { getSettings } from "@/lib/settings";
import { FALLBACK_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Back soon",
  robots: { index: false, follow: false },
};
// Always read live: the owner's message and phone number come from Settings.
export const dynamic = "force-dynamic";

const DEFAULT_MAINTENANCE_TEXT =
  "The website is down for a short while for maintenance. Your bookings are safe and your lessons go ahead as planned.";

/**
 * The page everyone except the signed-in admin sees while maintenance mode is on. The middleware rewrites every
 * public, auth (except /login) and /account URL to this page with status 503, Retry-After and noindex. It stands
 * alone (no header, footer or links to other pages) so there is nothing to click through to.
 */
export default async function MaintenancePage() {
  let message: string | null = null;
  let phone: string | null = null;
  try {
    const s = await getSettings();
    message = s.maintenanceMessage?.trim() || null;
    phone = s.businessPhone?.trim() || null;
  } catch (err) {
    console.error("maintenance page: settings unavailable", err);
  }
  const tel = phone?.replace(/[^\d+]/g, "");

  return (
    <main id="main" className="flex min-h-dvh items-center justify-center bg-sky-50 px-5 py-10">
      <div className="flex w-full max-w-prose flex-col items-center gap-6 rounded-card bg-white p-6 text-center shadow-card sm:p-10">
        <Logo variant="full" size={112} priority />
        <h1 className="text-h1">We&apos;re making some improvements</h1>
        <p className="text-lead whitespace-pre-line">{message ?? DEFAULT_MAINTENANCE_TEXT}</p>
        <div className="flex flex-col gap-2 border-t border-sky-200 pt-6">
          <p className="font-display font-medium">
            Need us urgently? Email{" "}
            <a href={`mailto:${FALLBACK_EMAIL}`} className="underline underline-offset-4">
              {FALLBACK_EMAIL}
            </a>
          </p>
          {phone && tel ? (
            <p>
              Or call{" "}
              <a href={`tel:${tel}`} className="font-display font-medium underline underline-offset-4">
                {phone}
              </a>
            </p>
          ) : null}
        </div>
      </div>
    </main>
  );
}
