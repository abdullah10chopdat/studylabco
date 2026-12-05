import "server-only";
import { MAINTENANCE_ACTION_MESSAGE } from "@/lib/maintenance-rules";
import { getSettings } from "@/lib/settings";

/**
 * Whether maintenance mode is on right now (a fresh read of settings, no cache: server actions are rare).
 * The pages are covered by the middleware, which uses a short cache; actions and booking services check the
 * database itself, so a request that slips past the middleware (or a stale cache) still cannot book or sign up.
 */
export async function maintenanceOn(): Promise<boolean> {
  return (await getSettings()).maintenanceMode;
}

/**
 * The refusal for parent and public server actions: the standard message while maintenance is on, else null.
 * Call it first in every parent/public action (never in admin actions, login or sign-out).
 */
export async function maintenanceRefusal(): Promise<string | null> {
  return (await maintenanceOn()) ? MAINTENANCE_ACTION_MESSAGE : null;
}
