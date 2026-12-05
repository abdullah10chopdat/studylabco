import Link from "next/link";
import { headers } from "next/headers";
import { MAINTENANCE_ADMIN_HEADER } from "@/lib/maintenance-rules";

/**
 * Thin banner on every non-admin page while maintenance mode is on and the viewer is the signed-in admin.
 * The middleware sets the header only for an admin at aal2 (and strips it from every incoming request), so
 * parents never see it. It needs no database read.
 */
export async function MaintenanceBanner() {
  if ((await headers()).get(MAINTENANCE_ADMIN_HEADER) !== "1") return null;
  return (
    <div role="status" className="bg-warning-50 px-5 py-2 text-center text-small font-semibold text-warning-700">
      Maintenance mode is on — parents see the maintenance page.{" "}
      <Link href="/admin/settings" className="underline underline-offset-4">
        Turn it off in Settings.
      </Link>
    </div>
  );
}

/** Red banner at the top of every admin page while maintenance mode is on. */
export function AdminMaintenanceBanner() {
  return (
    <div role="status" className="bg-danger-700 px-5 py-2 text-center text-small font-semibold text-white">
      The website is in maintenance mode.{" "}
      <Link href="/admin/settings" className="underline underline-offset-4">
        Go to Settings
      </Link>
    </div>
  );
}
