/**
 * G1: the group sessions switch (settings.groups_enabled), and the Sunday 08:30-10:30 1-to-1 window.
 * `now` is pinned: Sunday 1 Nov 2026 09:00 GMT.
 */
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { listAvailabilityRules } from "@/lib/admin/hours-ops";
import { getSettings, updateSettings } from "@/lib/settings";
import { bookWithPass, buyPass } from "@/lib/booking/pass-service";
import { createBooking, createGroupBooking, createSundayBundle } from "@/lib/booking/service";
import { loadGroupSessions, loadSlotData } from "@/lib/booking/data";
import { generateSlots } from "@/lib/calendar/slots";
import { failureMessage } from "@/lib/booking/results";
import { closeDb, createChild, createUser, db, resetData, setGroupsEnabled } from "./setup";

const NOW = new Date("2026-11-01T09:00:00Z");
let parentId: string;
let gcse: string;
let stdout: { mockRestore: () => void };

async function approved(child: string) {
  await db.query(
    `insert into agreements (child_id, policy_version, emergency_contact_name, emergency_contact_phone, consent_contact, signed_name)
     values ($1, '2026-11-01', 'Gran', '01632960123', true, 'Pat Parent')`,
    [child],
  );
  await db.query("insert into student_status (child_id, assessment_completed_at, approved_at) values ($1, now(), now())", [child]);
}

beforeEach(async () => {
  await setGroupsEnabled(false); // the launch default; resetData() leaves settings alone
  await resetData();
  parentId = (await createUser({ fullName: "Pat Parent" })).id;
  gcse = await createChild(parentId, { firstName: "Senior", schoolYear: 10, level: "GCSE" });
  await approved(gcse);
  await db.query("select public.ensure_group_sessions('2026-12-31')");
  stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true) as unknown as typeof stdout;
});
afterEach(() => stdout.mockRestore());
afterAll(async () => {
  await setGroupsEnabled(false);
  await closeDb();
});

/** A GCSE session a week ahead (clear of the minimum notice). */
const firstSession = async (level: string) =>
  (await db.query<{ id: string }>(
    "select id from group_sessions where level = $1 and (starts_at at time zone 'Europe/London')::date = '2026-11-08' order by starts_at limit 1",
    [level],
  )).rows[0].id;

describe("groups switch", () => {
  test("the setting defaults to off and round-trips through getSettings/updateSettings", async () => {
    const { rows } = await db.query("select groups_enabled from settings");
    expect(rows[0].groups_enabled).toBe(false);
    expect((await getSettings()).groupsEnabled).toBe(false);
    expect((await updateSettings({ groupsEnabled: true })).groupsEnabled).toBe(true);
    expect((await getSettings()).groupsEnabled).toBe(true);
  });

  test("the failure reason has parent-facing copy", () => {
    expect(failureMessage("groups_unavailable")).toBe("Group sessions aren't available at the moment.");
  });

  describe("off", () => {
    beforeEach(() => setGroupsEnabled(false));

    test("createGroupBooking, createSundayBundle, buyPass and bookWithPass return groups_unavailable", async () => {
      const sessionId = await firstSession("GCSE");
      expect(await createGroupBooking({ parentId, childId: gcse, sessionId, coolingOff: true }, { now: NOW })).toEqual({ ok: false, reason: "groups_unavailable" });
      expect(await createSundayBundle({ parentId, childId: gcse, date: "2026-11-08", coolingOff: true }, { now: NOW })).toEqual({ ok: false, reason: "groups_unavailable" });
      expect(await buyPass({ parentId, childId: gcse, sessions: 6, coolingOff: true }, { now: NOW })).toEqual({ ok: false, reason: "groups_unavailable" });
      // Even for a pass id that does not exist, the switch answers first.
      expect(await bookWithPass({ parentId, passId: "00000000-0000-0000-0000-000000000000", sessionId }, { now: NOW })).toEqual({ ok: false, reason: "groups_unavailable" });
      expect((await db.query("select count(*)::int n from bookings")).rows[0].n).toBe(0);
      expect((await db.query("select count(*)::int n from passes")).rows[0].n).toBe(0);
    });

    test("bookWithPass refuses for a real, paid pass bought while groups were on", async () => {
      await setGroupsEnabled(true);
      const bought = await buyPass({ parentId, childId: gcse, sessions: 6, coolingOff: true }, { now: NOW });
      if (!bought.ok) throw new Error(bought.reason);
      await db.query("update passes set status = 'active', paid_at = $2, expires_at = $3 where id = $1", [bought.passId, NOW, "2027-05-01T00:00:00Z"]);
      await setGroupsEnabled(false);
      const sessionId = await firstSession("GCSE");
      expect(await bookWithPass({ parentId, passId: bought.passId, sessionId }, { now: new Date("2026-11-01T09:00:00Z") })).toEqual({ ok: false, reason: "groups_unavailable" });
    });
  });

  describe("on", () => {
    beforeEach(() => setGroupsEnabled(true));

    test("group seat, Sunday bundle and pass all succeed", async () => {
      const sessionId = await firstSession("GCSE");
      expect(await createGroupBooking({ parentId, childId: gcse, sessionId, coolingOff: true }, { now: NOW })).toMatchObject({ ok: true });
      const other = await createChild(parentId, { firstName: "Other", schoolYear: 11, level: "GCSE" });
      await approved(other);
      expect((await createSundayBundle({ parentId, childId: other, date: "2026-11-08", coolingOff: true }, { now: NOW })).ok).toBe(true);
      expect((await buyPass({ parentId, childId: gcse, sessions: 10, coolingOff: true }, { now: NOW })).ok).toBe(true);
    });
  });
});

describe("Sunday 08:30-10:30 1-to-1 window", () => {
  test("seeded for term and holiday, 1-to-1 and assessment, every location", async () => {
    const rules = (await listAvailabilityRules()).filter((r) => r.weekday === 0 && r.startTime === "08:30");
    expect(rules.map((r) => r.period).sort()).toEqual(["holiday", "term"]);
    for (const r of rules) {
      expect(r.endTime).toBe("10:30");
      expect([...r.kinds].sort()).toEqual(["assessment", "one_to_one"]);
      expect([...r.locations].sort()).toEqual(["home_visit", "online", "tutor_place"]);
    }
    // And the existing 10:30-17:30 window is still there, touching it.
    const later = (await listAvailabilityRules()).filter((r) => r.weekday === 0 && r.startTime === "10:30");
    expect(later).toHaveLength(2);
  });

  test("generateSlots offers Sunday 08:30 and 09:30 (then 10:30 onwards)", async () => {
    const sunday = "2026-11-08"; // Autumn 2 term, GMT
    const data = await loadSlotData(sunday, sunday);
    const slots = generateSlots({ ...data, now: NOW, fromDate: sunday, toDate: sunday, kind: "one_to_one", location: "tutor_place", settings: await getSettings() });
    const times = slots.map((s) => s.startsAt.toISOString().slice(11, 16));
    expect(times.slice(0, 3)).toEqual(["08:30", "09:30", "10:30"]);
    expect(times.at(-1)).toBe("16:30");
  });
});

describe("a 1-to-1 booked over an empty group session while groups were off", () => {
  const SUNDAY = "2026-11-08";
  let lessonId: string;
  let groupId: string; // Sunday 08:15, which the 08:30 lesson overlaps

  beforeEach(async () => {
    await setGroupsEnabled(false);
    const r = await createBooking(
      { parentId, childId: gcse, kind: "one_to_one", location: "tutor_place", startsAt: new Date("2026-11-08T08:30:00Z"), coolingOff: true },
      { now: NOW },
    );
    if (!r.ok) throw new Error(`1-to-1 not booked: ${r.reason}`);
    lessonId = r.bookingId;
    groupId = (await db.query<{ id: string }>("select id from group_sessions where starts_at = '2026-11-08T08:15:00Z'")).rows[0].id;
    await setGroupsEnabled(true);
  });

  test("the group session cannot be booked, even directly", async () => {
    expect(await createGroupBooking({ parentId, childId: gcse, sessionId: groupId, coolingOff: true }, { now: NOW })).toEqual({ ok: false, reason: "session_clash" });
    expect(failureMessage("session_clash")).toBe("That session is no longer available. Please choose another.");
    expect((await db.query("select count(*)::int n from bookings where kind = 'group'")).rows[0].n).toBe(0);
  });

  test("the session is not offered, but the day's other sessions are", async () => {
    const { sessions } = await loadGroupSessions("2026-11-08T00:00:00Z", "2026-11-09T00:00:00Z");
    expect(sessions.map((x) => x.id)).not.toContain(groupId);
    const clearOf = await loadGroupSessions("2026-11-15T00:00:00Z", "2026-11-16T00:00:00Z");
    expect(clearOf.sessions.length).toBeGreaterThan(0);
  });

  test("reserve_group_seat raises session_clash under the session lock", async () => {
    await expect(db.query("select public.reserve_group_seat($1, $2, $3, 1800)", [groupId, parentId, gcse])).rejects.toMatchObject({ code: "P0001", message: "session_clash" });
  });

  test("ensure_group_sessions does not create a session on top of the lesson, and does once it is cancelled", async () => {
    await db.query("delete from group_sessions where (starts_at at time zone 'Europe/London')::date = $1", [SUNDAY]);
    await db.query("select public.ensure_group_sessions('2026-12-31')");
    const onDay = () => db.query("select starts_at from group_sessions where (starts_at at time zone 'Europe/London')::date = $1", [SUNDAY]);
    expect((await onDay()).rows).toHaveLength(0);
    await db.query("update bookings set status = 'cancelled' where id = $1", [lessonId]);
    await db.query("select public.ensure_group_sessions('2026-12-31')");
    expect((await onDay()).rows.length).toBeGreaterThan(0);
  });
});
