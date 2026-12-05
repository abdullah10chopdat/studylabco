import { AdminMaintenanceBanner, MaintenanceBanner } from "@/components/site/MaintenanceBanner";
import { Footer } from "@/components/site/Footer";
import { OfferBanner } from "@/components/site/OfferBanner";
import { Header, type HeaderArea } from "@/components/site/Header";
import { offerBannerVisible } from "@/lib/offer";
import { mainNav } from "@/lib/site";
import { siteContact } from "@/lib/public/data";

/**
 * Skip link, header, main landmark and footer, shared by every page group.
 * Contact details come from settings (ruling R1): the phone is hidden until set.
 */
export async function SiteShell({ children, area = "public" }: Readonly<{ children: React.ReactNode; area?: HeaderArea }>) {
  const contact = await siteContact();
  const nav = mainNav(contact.groupsEnabled);
  // Not on admin pages (the admin sees a status line on the Opening offer card instead). A date check at render:
  // the layouts are force-dynamic, so the bar disappears on its own after the last day.
  const offerText = area !== "admin" && offerBannerVisible(contact, new Date()) ? contact.offerBannerText : null;
  const adminBanner = area === "admin" && contact.maintenanceMode;
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-full bg-navy-900 px-5 py-3 font-display font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to main content
      </a>
      {adminBanner ? <AdminMaintenanceBanner /> : area === "admin" ? null : <MaintenanceBanner />}
      {offerText ? <OfferBanner text={offerText} /> : null}
      <Header nav={nav} email={contact.email} phone={contact.phone ?? undefined} area={area} />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        {children}
      </main>
      <Footer
        nav={nav}
        email={contact.email}
        phone={contact.phone ?? undefined}
        address={contact.address ?? undefined}
        ownerName={contact.ownerName ?? undefined}
      />
    </div>
  );
}
