/**
 * Maintenance mode rules that need no server code, so the middleware (edge runtime) and tests can share them.
 * The settings switch itself is `settings.maintenance_mode`.
 */

/** What a parent/public server action says while the website is down. */
export const MAINTENANCE_ACTION_MESSAGE = "The website is down for maintenance. Please try again soon.";

/** Set by the middleware (never by a client) on requests from the signed-in admin while maintenance is on. */
export const MAINTENANCE_ADMIN_HEADER = "x-maintenance-admin";

/** How long a maintenance response tells crawlers to wait (seconds). */
export const MAINTENANCE_RETRY_AFTER = "3600";

const EXACT = new Set(["/login", "/reset", "/admin", "/robots.txt", "/maintenance", "/icon.svg", "/apple-icon.png", "/manifest.webmanifest", "/favicon.ico"]);
const PREFIXES = ["/admin/", "/auth/", "/api/calendar/", "/api/admin/", "/_next/"];

/**
 * Paths that keep working for everyone while maintenance is on: the admin, sign-in and password reset (so the owner can always get back in),
 * the auth callback, the daily reminders, calendar feeds, backups, static assets and robots.txt.
 */
export function staysUpDuringMaintenance(pathname: string): boolean {
  return EXACT.has(pathname) || pathname === "/api/cron/daily" || PREFIXES.some((p) => pathname.startsWith(p));
}
