import type { Level, LocationKind, Settings } from "@/lib/types";

/**
 * A family's opening-offer price lock (from their profile): 1-to-1 lessons on or before `until` (a London date) cost
 * the lower of today's price and the locked price. A null price means no lock on that level.
 */
export interface PriceLock {
  until: string;
  gcsePence: number | null;
  ks3Pence: number | null;
}

export type QuoteItem =
  | {
      type: "assessment" | "one_to_one";
      level: Level;
      location: LocationKind;
      /** London date of the lesson ('YYYY-MM-DD'); with `lock`, decides whether the lock covers it. 1-to-1 only. */
      lessonDate?: string;
      lock?: PriceLock | null;
    }
  | { type: "group"; level: Level }
  | { type: "pass"; level: Level; sessions: 6 | 10 }
  | { type: "sunday_bundle" };

export interface Quote {
  basePence: number;
  travelPence: number;
  totalPence: number;
  perBookingPence: number[];
  /** The family's locked price was used and is lower than today's price (the review shows "Opening offer price"). */
  lockApplied: boolean;
}

/** Splits total evenly across n bookings; the remainder goes on the first. */
export function split(total: number, n: number): number[] {
  const each = Math.floor(total / n);
  const parts = Array<number>(n).fill(each);
  parts[0] += total - each * n;
  return parts;
}

/** The settings a quote reads (a full Settings object also fits). */
export type PriceSettings = Pick<
  Settings,
  | "priceAssessmentPence"
  | "priceOneToOnePence"
  | "priceGroupPence"
  | "priceKs3AssessmentPence"
  | "priceKs3OneToOnePence"
  | "priceKs3GroupPence"
  | "passPrices"
  | "priceSundayBundlePence"
  | "travelFeePence"
>;

/** The 1-to-1 base price after any family lock: the lower of today's price and the locked price while the lock covers `lessonDate`. */
function lockedOneToOne(current: number, level: Level, lessonDate: string | undefined, lock: PriceLock | null | undefined): { pence: number; applied: boolean } {
  if (!lock || !lessonDate || lessonDate > lock.until) return { pence: current, applied: false };
  const locked = level === "KS3" ? lock.ks3Pence : lock.gcsePence;
  if (locked === null || locked >= current) return { pence: current, applied: false };
  return { pence: locked, applied: true };
}

export function quote(item: QuoteItem, s: PriceSettings): Quote {
  switch (item.type) {
    case "assessment":
    case "one_to_one": {
      const ks3 = item.level === "KS3";
      const current =
        item.type === "assessment"
          ? ks3 ? s.priceKs3AssessmentPence : s.priceAssessmentPence
          : ks3 ? s.priceKs3OneToOnePence : s.priceOneToOnePence;
      // The lock only ever applies to 1-to-1 lessons (never assessments, groups or passes).
      const { pence: basePence, applied } =
        item.type === "one_to_one" ? lockedOneToOne(current, item.level, item.lessonDate, item.lock) : { pence: current, applied: false };
      const travelPence = item.location === "home_visit" ? s.travelFeePence : 0;
      const totalPence = basePence + travelPence;
      return { basePence, travelPence, totalPence, perBookingPence: [totalPence], lockApplied: applied };
    }
    case "group": {
      const p = item.level === "KS3" ? s.priceKs3GroupPence : s.priceGroupPence;
      return { basePence: p, travelPence: 0, totalPence: p, perBookingPence: [p], lockApplied: false };
    }
    case "pass": {
      const t = s.passPrices[item.level][String(item.sessions) as "6" | "10"];
      return { basePence: t, travelPence: 0, totalPence: t, perBookingPence: split(t, item.sessions), lockApplied: false };
    }
    case "sunday_bundle": {
      const t = s.priceSundayBundlePence;
      return { basePence: t, travelPence: 0, totalPence: t, perBookingPence: split(t, 2), lockApplied: false };
    }
  }
}
