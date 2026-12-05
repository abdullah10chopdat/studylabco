import type { Settings } from "@/lib/types";
import { londonDateOf } from "@/lib/time";

/** The banner text is at most this many characters (also a database CHECK). */
export const MAX_OFFER_BANNER = 160;

/** What the opening-offer banner reads from Settings. */
export type OfferBannerSettings = Pick<Settings, "offerBannerText" | "offerEndsOn">;

/** A real calendar date written YYYY-MM-DD (2027-02-30 is not one). */
export function isIsoDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2027-01-05" -> "5 Jan". */
export function formatShortDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${d} ${SHORT_MONTHS[m - 1]}`;
}

/** "2027-04-11" -> "11 April 2027". */
export function formatLongDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${LONG_MONTHS[m - 1]} ${y}`;
}

/**
 * Whether the banner shows right now: it has text, an end date is set, and today's London date is on or before
 * that end date. It is a date check at render time, so the banner goes by itself after the last day (no cron).
 */
export function offerBannerVisible(s: OfferBannerSettings, now: Date): boolean {
  if (!s.offerBannerText?.trim() || !s.offerEndsOn) return false;
  return londonDateOf(now) <= s.offerEndsOn;
}

/** The admin's line on the Opening offer card. */
export function bannerStatusLine(s: OfferBannerSettings, now: Date): string {
  return offerBannerVisible(s, now) && s.offerEndsOn ? `Banner showing until ${formatShortDate(s.offerEndsOn)}` : "Banner not showing";
}

/** What the grant reads from Settings. */
export type LockGrantSettings = Pick<
  Settings,
  "offerEndsOn" | "priceLockUntil" | "priceOneToOnePence" | "priceKs3OneToOnePence"
>;

/**
 * The family price lock a new Assessment booking earns, or null. Only while today's London date is on or before the
 * offer end date and a lock end date is set; the locked prices are today's 1-to-1 prices at that moment.
 * (The caller also checks that the family has no lock yet.)
 */
export function lockToGrant(s: LockGrantSettings, now: Date): { until: string; gcsePence: number; ks3Pence: number } | null {
  if (!s.offerEndsOn || !s.priceLockUntil) return null;
  if (londonDateOf(now) > s.offerEndsOn) return null;
  return { until: s.priceLockUntil, gcsePence: s.priceOneToOnePence, ks3Pence: s.priceKs3OneToOnePence };
}

/** Whether a family lock still covers lessons from today (London date) onwards. */
export function lockActive(lock: { until: string } | null, now: Date): boolean {
  return lock !== null && londonDateOf(now) <= lock.until;
}
