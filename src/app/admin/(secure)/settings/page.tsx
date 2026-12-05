import type { Metadata } from "next";
import { FeedLink } from "@/components/admin/settings/FeedLink";
import { MaintenanceCard } from "@/components/admin/settings/MaintenanceCard";
import { OfferCard } from "@/components/admin/settings/OfferCard";
import { SettingsForm } from "@/components/admin/settings/SettingsForm";
import { buttonClasses, ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { requireAdmin } from "@/lib/admin-guard";
import { settingsToFormInput } from "@/lib/admin/settings-validation";
import { bannerStatusLine } from "@/lib/offer";
import { siteUrl } from "@/lib/email/config";
import { getPrivateSettings, getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  await requireAdmin();
  const [settings, priv] = await Promise.all([getSettings(), getPrivateSettings()]);

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-h1">Settings</h1>
      <MaintenanceCard initialOn={settings.maintenanceMode} initialMessage={settings.maintenanceMessage ?? ""} />
      <OfferCard
        initial={{ bannerText: settings.offerBannerText ?? "", endsOn: settings.offerEndsOn ?? "", lockUntil: settings.priceLockUntil ?? "" }}
        statusLine={bannerStatusLine(settings, new Date())}
      />

      <Card as="section" aria-labelledby="hours-h" className="flex flex-col gap-4 p-4 sm:p-6">
        <h2 id="hours-h" className="text-h2">
          Teaching hours and term dates
        </h2>
        <p>Set the weekly times lessons can be booked, and which dates count as term time.</p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/admin/settings/hours" variant="secondary">
            Teaching hours
          </ButtonLink>
          <ButtonLink href="/admin/settings/terms" variant="secondary">
            Term dates
          </ButtonLink>
        </div>
      </Card>

      <SettingsForm initial={settingsToFormInput(settings, priv)} />

      <Card as="section" aria-labelledby="feed-h" className="flex flex-col gap-4 p-4 sm:p-6">
        <h2 id="feed-h" className="text-h2">
          Calendar link
        </h2>
        <FeedLink siteUrl={siteUrl()} initialToken={priv.calendarFeedToken} />
      </Card>

      <Card as="section" aria-labelledby="backup-h" className="flex flex-col gap-4 p-4 sm:p-6">
        <h2 id="backup-h" className="text-h2">
          Backup
        </h2>
        <p>Download everything (families, bookings, money and settings) as one file. Keep it somewhere safe: it contains personal details.</p>
        {/* A plain link, not next/link: the response is a file download. */}
        <a href="/api/admin/backup" download className={buttonClasses({ variant: "secondary", className: "self-start" })}>
          Download backup
        </a>
      </Card>
    </div>
  );
}
