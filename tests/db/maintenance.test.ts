/**
 * G2: maintenance mode (settings.maintenance_mode / maintenance_message).
 * The booking services refuse while it is on; the admin and everything else is unchanged when it is off.
 * `now` is pinned: Sunday 1 Nov 2026 09:00 GMT.
 */
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { saveMaintenance, saveSettings } from "@/lib/admin/settings-ops";
import { settingsToFormInput } from "@/lib/admin/settings-validation";
import { getPrivateSettings, getSettings, updateSettings } from "@/lib/settings";
import { buyPass, bookWithPass } from "@/lib/booking/pass-service";
import { createBooking, createGroupBooking, createSundayBundle } from "@/lib/booking/service";
import { failureMessage } from "@/lib/booking/results";
import { MAINTENANCE_ACTION_MESSAGE } from "@/lib/maintenance-rules";
import { maintenanceRefusal } from "@/lib/maintenance";
import { closeDb, createChild, createUser, db, resetData, setGroupsEnabled } from "./setup";

const NOW = new Date("2026-11-01T09:00:00Z");
let parentId: string;
let child: string;
let stdout: { mockRestore: () => void };

async function setMaintenance(on: boolean, message: string | null = null) {
  await db.query("update public.settings set maintenance_mode = $1, maintenance_message = $2 where id = 1", [on, message]);
}

beforeEach(async () => {
  await setMaintenance(false);
  await setGroupsEnabled(true);
  await resetData();
  parentId = (await createUser({ fullName: "Pat Parent" })).id;
  child = await createChild(parentId, { firstName: "Senior", schoolYear: 10, level: "GCSE" });
  await db.query(
    `insert into agreements (child_id, policy_version, emergency_contact_name, emergency_contact_phone, consent_contact, signed_name)
     values ($1, '2026-11-01', 'Gran', '01632960123', true, 'Pat Parent')`,
    [child],
  );
  await db.query("insert into student_status (child_id, assessment_completed_at, approved_at) values ($1, now(), now())", [child]);
  stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true) as unknown as typeof stdout;
});
afterEach(() => stdout.mockRestore());
afterAll(async () => {
  await setMaintenance(false);
  await setGroupsEnabled(false);
  await closeDb();
});

const slot = new Date("2026-11-02T17:00:00Z");
const oneToOne = () =>
  createBooking(
    { parentId, childId: child, kind: "one_to_one", location: "tutor_place", startsAt: slot, coolingOff: true },
    { now: NOW },
  );

describe("maintenance mode", () => {
  test("defaults to off with no message, and round-trips through getSettings/updateSettings", async () => {
    const { rows } = await db.query("select maintenance_mode, maintenance_message from settings");
    expect(rows[0]).toEqual({ maintenance_mode: false, maintenance_message: null });
    const on = await updateSettings({ maintenanceMode: true, maintenanceMessage: "Back at 6pm." });
    expect([on.maintenanceMode, on.maintenanceMessage]).toEqual([true, "Back at 6pm."]);
    expect((await getSettings()).maintenanceMode).toBe(true);
  });

  test("the database refuses a message over 300 characters", async () => {
    await expect(setMaintenance(true, "a".repeat(301))).rejects.toThrow();
    await setMaintenance(true, "a".repeat(300));
  });

  test("a parent's booking is refused while on, and works again when off", async () => {
    await setMaintenance(true);
    const res = await oneToOne();
    expect(res).toEqual({ ok: false, reason: "maintenance" });
    const { rows } = await db.query("select count(*)::int as n from bookings");
    expect(rows[0].n).toBe(0);

    await setMaintenance(false);
    expect((await oneToOne()).ok).toBe(true);
  });

  test("group bookings, Sunday bundles and passes are refused while on", async () => {
    await setMaintenance(true);
    const group = await createGroupBooking({ parentId, childId: child, sessionId: "00000000-0000-4000-8000-000000000000", coolingOff: true }, { now: NOW });
    const bundle = await createSundayBundle({ parentId, childId: child, date: "2026-11-08", coolingOff: true }, { now: NOW });
    const pass = await buyPass({ parentId, childId: child, sessions: 6, coolingOff: true });
    const withPass = await bookWithPass({ parentId, passId: "00000000-0000-4000-8000-000000000000", sessionId: "00000000-0000-4000-8000-000000000001" }, { now: NOW });
    for (const r of [group, bundle, pass, withPass]) expect(r).toEqual({ ok: false, reason: "maintenance" });
  });

  test("the refusal has the standard wording", () => {
    expect(failureMessage("maintenance")).toBe(MAINTENANCE_ACTION_MESSAGE);
  });

  test("maintenanceRefusal() (used by every parent/public action) reads the live switch", async () => {
    expect(await maintenanceRefusal()).toBeNull();
    await setMaintenance(true);
    expect(await maintenanceRefusal()).toBe(MAINTENANCE_ACTION_MESSAGE);
    await setMaintenance(false);
    expect(await maintenanceRefusal()).toBeNull();
  });

  test("saveMaintenance turns it on and off, trims the message, and rejects one over 300 characters", async () => {
    expect(await saveMaintenance(true, "  Back at 6pm.  ")).toEqual({ ok: true });
    expect(await getSettings()).toMatchObject({ maintenanceMode: true, maintenanceMessage: "Back at 6pm." });
    expect(await saveMaintenance(false, "")).toEqual({ ok: true });
    expect(await getSettings()).toMatchObject({ maintenanceMode: false, maintenanceMessage: null });
    expect(await saveMaintenance(true, "a".repeat(301))).toMatchObject({ ok: false });
    expect((await getSettings()).maintenanceMode).toBe(false);
  });

  test("saving the main settings form never changes maintenance mode", async () => {
    await saveMaintenance(true, "Back soon");
    const form = settingsToFormInput(await getSettings(), await getPrivateSettings());
    // A stale form (loaded while maintenance was off) must not switch it back.
    expect(await saveSettings({ ...form, maintenanceMode: false, maintenanceMessage: "" })).toEqual({ ok: true });
    expect(await getSettings()).toMatchObject({ maintenanceMode: true, maintenanceMessage: "Back soon" });
  });
});
