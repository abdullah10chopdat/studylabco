import "server-only";
import { lockToGrant } from "@/lib/offer";
import { mapPriceLock, type PriceLockRow } from "@/lib/supabase/mappers";
import type { Settings } from "@/lib/types";
import { db } from "./data";
import type { PriceLock } from "./pricing";

const LOCK_COLUMNS = "price_lock_until, locked_one_to_one_pence, locked_ks3_one_to_one_pence";

/** A parent's price lock (service client), or null. */
export async function loadPriceLock(parentId: string): Promise<PriceLock | null> {
  const { data, error } = await db().from("profiles").select(LOCK_COLUMNS).eq("id", parentId).maybeSingle();
  if (error) throw new Error(`Could not load price lock: ${error.message}`);
  return mapPriceLock(data as PriceLockRow | null);
}

/**
 * The automatic opening-offer grant, called after a parent's Assessment booking has been created. If today's London
 * date is on or before settings.offerEndsOn and settings.priceLockUntil is set, a family without a lock gets
 * priceLockUntil and today's 1-to-1 prices locked. The update only matches a row whose lock is still empty, so it is
 * idempotent and two bookings at once cannot overwrite each other. The lock is kept if the Assessment is cancelled later
 * (a deliberate, generous rule). Returns whether this call granted it.
 */
export async function grantPriceLockIfEligible(parentId: string, settings: Settings, now: Date): Promise<boolean> {
  const grant = lockToGrant(settings, now);
  if (!grant) return false;
  const { data, error } = await db()
    .from("profiles")
    .update({ price_lock_until: grant.until, locked_one_to_one_pence: grant.gcsePence, locked_ks3_one_to_one_pence: grant.ks3Pence })
    .eq("id", parentId)
    .is("price_lock_until", null)
    .select("id");
  if (error) throw new Error(`Could not grant price lock: ${error.message}`);
  return (data?.length ?? 0) > 0;
}
