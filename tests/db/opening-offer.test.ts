/**
 * G3: the opening offer (settings.offer_banner_text / offer_ends_on / price_lock_until, migration 0018) and the
 * family price lock on profiles. `now` is pinned: Sunday 1 Nov 2026 09:00 GMT. Mondays 17:00 in term time are free.
 * The offer here ends 15 Nov and the lock covers lessons up to 15 Nov, so Mon 9 Nov is covered and Mon 16 Nov is not.
 */
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { removePriceLock, setPriceLock } from "@/lib/admin/family-ops";
import { addManualBooking } from "@/lib/admin/manual-booking";
import { saveOffer, saveSettings } from "@/lib/admin/settings-ops";
import { settingsToFormInput } from "@/lib/admin/settings-validation";
import { cancelBookingForParent } from "@/lib/booking/cancel";
import { loadPriceLock } from "@/lib/booking/price-lock";
import { createBooking } from "@/lib/booking/service";
import { getPrivateSettings, getSettings } from "@/lib/settings";
import { asService, asUser, closeDb, createChild, createUser, db, resetData } from "./setup";

const NOW = new Date("2026-11-01T09:00:00Z");
const MON_2 = new Date("2026-11-02T17:00:00Z");
const MON_9 = new Date("2026-11-09T17:00:00Z");
const MON_16 = new Date("2026-11-16T17:00:00Z");

let parentId: string;
let child: string;
let sibling: string;
let stdout: { mockRestore: () => void };

async function setOffer(over: { text?: string | null; endsOn?: string | null; lockUntil?: string | null } = {}) {
  await db.query("update public.settings set offer_banner_text = $1, offer_ends_on = $2, price_lock_until = $3 where id = 1", [
    over.text === undefined ? "Opening offer" : over.text,
    over.endsOn === undefined ? "2026-11-15" : over.endsOn,
    over.lockUntil === undefined ? "2026-11-15" : over.lockUntil,
  ]);
}
const lockRow = async (id = parentId) =>
  (await db.query("select price_lock_until::text as until, locked_one_to_one_pence as gcse, locked_ks3_one_to_one_pence as ks3 from profiles where id = $1", [id])).rows[0];

async function signAndApprove(c: string) {
  await db.query(
    `insert into agreements (child_id, policy_version, emergency_contact_name, emergency_contact_phone, consent_contact, signed_name)
     values ($1, '2026-11-01', 'Gran', '01632960123', true, 'Pat Parent')`,
    [c],
  );
}
const approve = (c: string) => db.query("insert into student_status (child_id, assessment_completed_at, approved_at) values ($1, now(), now())", [c]);

const book = (kind: "assessment" | "one_to_one", startsAt: Date, childId = child, now = NOW) =>
  createBooking({ parentId, childId, kind, location: "tutor_place", startsAt, coolingOff: true }, { now });
const priceOf = async (id: string) => (await db.query("select price_pence from bookings where id = $1", [id])).rows[0].price_pence as number;
const raisePrices = () => db.query("update public.settings set price_one_to_one_pence = 3000, price_ks3_one_to_one_pence = 2500 where id = 1");

beforeEach(async () => {
  await resetData();
  await db.query("update public.settings set price_one_to_one_pence = 2500, price_ks3_one_to_one_pence = 2000 where id = 1");
  await setOffer();
  parentId = (await createUser({ fullName: "Pat Parent" })).id;
  child = await createChild(parentId, { firstName: "Senior", schoolYear: 10, level: "GCSE" });
  sibling = await createChild(parentId, { firstName: "Junior", schoolYear: 8, level: "KS3" });
  await signAndApprove(child);
  await signAndApprove(sibling);
  stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true) as unknown as typeof stdout;
});
afterEach(() => stdout.mockRestore());
afterAll(async () => {
  await db.query(
    `update public.settings set offer_banner_text = null, offer_ends_on = null, price_lock_until = null,
            price_one_to_one_pence = 2500, price_ks3_one_to_one_pence = 2000 where id = 1`,
  );
  await closeDb();
});

describe("settings columns", () => {
  test("default to null, and the round trip works", async () => {
    await db.query("update public.settings set offer_banner_text = null, offer_ends_on = null, price_lock_until = null where id = 1");
    const s = await getSettings();
    expect([s.offerBannerText, s.offerEndsOn, s.priceLockUntil]).toEqual([null, null, null]);
    expect(await saveOffer("Opening offer", "2027-01-05", "2027-04-11")).toEqual({ ok: true });
    const t = await getSettings();
    expect([t.offerBannerText, t.offerEndsOn, t.priceLockUntil]).toEqual(["Opening offer", "2027-01-05", "2027-04-11"]);
  });

  test("the database refuses banner text over 160 characters", async () => {
    await expect(setOffer({ text: "a".repeat(161) })).rejects.toThrow();
    await setOffer({ text: "a".repeat(160) });
  });

  test("saveOffer validates; saveSettings (the big form) never overwrites the offer", async () => {
    const bad = await saveOffer("Offer", "2027-01-05", "2027-01-04");
    expect(bad.ok).toBe(false);
    expect((await getSettings()).offerEndsOn).toBe("2026-11-15");
    const form = settingsToFormInput(await getSettings(), await getPrivateSettings());
    // A stale form with different offer values must not change the stored ones.
    const res = await saveSettings({ ...form, offerBannerText: "Stale", offerEndsOn: "2030-01-01", priceLockUntil: "2030-02-02" });
    expect(res.ok).toBe(true);
    const s = await getSettings();
    expect([s.offerBannerText, s.offerEndsOn, s.priceLockUntil]).toEqual(["Opening offer", "2026-11-15", "2026-11-15"]);
  });
});

describe("the automatic grant", () => {
  test("an Assessment booked during the offer grants the lock once, with today's 1-to-1 prices", async () => {
    expect((await book("assessment", MON_2)).ok).toBe(true);
    expect(await lockRow()).toEqual({ until: "2026-11-15", gcse: 2500, ks3: 2000 });

    // A later Assessment for a sibling, after prices went up, does not touch the lock.
    await raisePrices();
    expect((await book("assessment", new Date("2026-11-03T17:00:00Z"), sibling)).ok).toBe(true);
    expect(await lockRow()).toEqual({ until: "2026-11-15", gcse: 2500, ks3: 2000 });
  });

  test("the last day of the offer (London date) still grants", async () => {
    await setOffer({ endsOn: "2026-11-01" });
    expect((await book("assessment", new Date("2026-11-03T17:00:00Z"), child, new Date("2026-11-01T23:30:00Z"))).ok).toBe(true);
    expect((await lockRow()).until).toBe("2026-11-15");
  });

  test("an Assessment booked after the offer ended does not grant it", async () => {
    await setOffer({ endsOn: "2026-10-31" });
    expect((await book("assessment", MON_2)).ok).toBe(true);
    expect((await lockRow()).until).toBeNull();
  });

  test("with no price_lock_until set, nothing is granted", async () => {
    await setOffer({ lockUntil: null });
    expect((await book("assessment", MON_2)).ok).toBe(true);
    expect(await lockRow()).toEqual({ until: null, gcse: null, ks3: null });
  });

  test("a 1-to-1 booking never grants a lock", async () => {
    await approve(child);
    expect((await book("one_to_one", MON_2)).ok).toBe(true);
    expect((await lockRow()).until).toBeNull();
  });

  test("a refused Assessment grants nothing", async () => {
    await db.query("update profiles set is_blocked = true where id = $1", [parentId]);
    expect((await book("assessment", MON_2)).ok).toBe(false);
    expect((await lockRow()).until).toBeNull();
  });

  test("cancelling the Assessment keeps the lock (a deliberate, generous rule)", async () => {
    const res = await book("assessment", MON_9);
    if (!res.ok) throw new Error("booking failed");
    const cancelled = await cancelBookingForParent(parentId, res.bookingId, { now: NOW });
    expect(cancelled.ok).toBe(true);
    expect((await db.query("select status::text as s from bookings where id = $1", [res.bookingId])).rows[0].s).toBe("cancelled");
    expect((await lockRow()).until).toBe("2026-11-15");
  });
});

describe("pricing with a lock", () => {
  async function lockedFamily() {
    expect((await book("assessment", MON_2)).ok).toBe(true);
    await approve(child);
    await approve(sibling);
    await raisePrices();
  }

  test("a 1-to-1 on or before the until date keeps the locked price after prices go up", async () => {
    await lockedFamily();
    const r = await book("one_to_one", MON_9);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await priceOf(r.bookingId)).toBe(2500);
  });

  test("a 1-to-1 after the until date uses the new price", async () => {
    await lockedFamily();
    const r = await book("one_to_one", MON_16);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await priceOf(r.bookingId)).toBe(3000);
  });

  test("a KS3 child uses the KS3 locked price; the Assessment is never discounted", async () => {
    await lockedFamily();
    const r = await book("one_to_one", MON_9, sibling);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await priceOf(r.bookingId)).toBe(2000);
    const a = await book("assessment", new Date("2026-11-10T17:00:00Z"), child);
    expect(a.ok).toBe(false); // one Assessment per child (R9), so the first child's cannot be repeated
  });

  test("a family without a lock pays the new price", async () => {
    await approve(child);
    await raisePrices();
    const r = await book("one_to_one", MON_9);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await priceOf(r.bookingId)).toBe(3000);
  });

  test("the lock never raises a price: if today's price is lower than the locked one, today's applies", async () => {
    await lockedFamily();
    await db.query("update public.settings set price_one_to_one_pence = 2200 where id = 1");
    const r = await book("one_to_one", MON_9);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await priceOf(r.bookingId)).toBe(2200);
  });

  test("a null locked value falls back to the current price", async () => {
    await lockedFamily();
    await db.query("update profiles set locked_one_to_one_pence = null where id = $1", [parentId]);
    const r = await book("one_to_one", MON_9);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await priceOf(r.bookingId)).toBe(3000);
  });

  test("an admin's hand-made 1-to-1 is priced with the lock too", async () => {
    await lockedFamily();
    const r = await addManualBooking({ parentId, childId: child, kind: "one_to_one", location: "tutor_place", date: "2026-11-09", time: "17:00" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(await priceOf(r.bookingId)).toBe(2500);
    const late = await addManualBooking({ parentId, childId: child, kind: "one_to_one", location: "tutor_place", date: "2026-11-23", time: "17:00" });
    expect(late.ok).toBe(true);
    if (late.ok) expect(await priceOf(late.bookingId)).toBe(3000);
  });

  test("a home visit adds the unchanged travel fee to the locked price", async () => {
    await lockedFamily();
    const r = await createBooking(
      { parentId, childId: child, kind: "one_to_one", location: "home_visit", startsAt: new Date("2026-11-08T10:30:00Z"), homeAddress: "1 Road", postcode: "BB1 1AA", coolingOff: true },
      { now: NOW },
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      const row = (await db.query("select price_pence, travel_fee_pence from bookings where id = $1", [r.bookingId])).rows[0];
      expect(row).toEqual({ price_pence: 2500, travel_fee_pence: 500 });
    }
  });
});

describe("protect_profile_fields", () => {
  const columns: [string, unknown][] = [
    ["price_lock_until", "2030-01-01"],
    ["locked_one_to_one_pence", 1],
    ["locked_ks3_one_to_one_pence", 1],
  ];

  test.each(columns)("a parent cannot change %s", async (column, value) => {
    await expect(asUser(parentId).query(`update public.profiles set ${column} = $1 where id = $2`, [value, parentId])).rejects.toThrow(/protected_profile_field/);
    expect((await lockRow()).until).toBeNull();
  });

  test("a parent can still change their own name; the service role and the admin can change the lock", async () => {
    await asUser(parentId).query("update public.profiles set full_name = 'Pat P' where id = $1", [parentId]);
    await asService().query("update public.profiles set price_lock_until = '2027-04-11' where id = $1", [parentId]);
    expect((await lockRow()).until).toBe("2027-04-11");
    const admin = (await createUser({ role: "admin" })).id;
    await asUser(admin, "aal2").query("update public.profiles set locked_one_to_one_pence = 2400 where id = $1", [parentId]);
    expect((await lockRow()).gcse).toBe(2400);
  });
});

describe("admin lock edit and remove", () => {
  test("grants by hand, changes it, and removes it", async () => {
    expect(await setPriceLock(parentId, { until: "2027-04-11", gcsePounds: "25", ks3Pounds: "20.50" })).toEqual({ ok: true });
    expect(await lockRow()).toEqual({ until: "2027-04-11", gcse: 2500, ks3: 2050 });
    expect((await loadPriceLock(parentId))?.until).toBe("2027-04-11");

    expect(await setPriceLock(parentId, { until: "2027-05-01", gcsePounds: "24", ks3Pounds: "" })).toEqual({ ok: true });
    expect(await lockRow()).toEqual({ until: "2027-05-01", gcse: 2400, ks3: null });

    expect(await removePriceLock(parentId)).toEqual({ ok: true });
    expect(await lockRow()).toEqual({ until: null, gcse: null, ks3: null });
    expect(await loadPriceLock(parentId)).toBeNull();
  });

  test("refuses a bad date or price and an unknown family", async () => {
    expect((await setPriceLock(parentId, { until: "2027-02-30", gcsePounds: "25", ks3Pounds: "20" })).ok).toBe(false);
    expect((await setPriceLock(parentId, { until: "2027-04-11", gcsePounds: "twenty", ks3Pounds: "20" })).ok).toBe(false);
    expect((await setPriceLock(parentId, { until: "2027-04-11", gcsePounds: "25", ks3Pounds: "-1" })).ok).toBe(false);
    expect((await lockRow()).until).toBeNull();
    expect((await setPriceLock("00000000-0000-0000-0000-000000000000", { until: "2027-04-11", gcsePounds: "25", ks3Pounds: "20" })).ok).toBe(false);
    expect((await setPriceLock("not-a-uuid", { until: "2027-04-11", gcsePounds: "25", ks3Pounds: "20" })).ok).toBe(false);
    expect((await removePriceLock("00000000-0000-0000-0000-000000000000")).ok).toBe(false);
  });

  test("a removed lock means the new price again", async () => {
    await setPriceLock(parentId, { until: "2026-11-15", gcsePounds: "25", ks3Pounds: "20" });
    await approve(child);
    await raisePrices();
    await removePriceLock(parentId);
    const r = await book("one_to_one", MON_9);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await priceOf(r.bookingId)).toBe(3000);
  });
});
