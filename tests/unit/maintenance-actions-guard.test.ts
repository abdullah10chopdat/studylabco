import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

/**
 * While maintenance mode is on every parent/public server action must refuse, server-side. The middleware only covers
 * pages, and an action can be called directly, so each one asks maintenanceRefusal() before doing anything else.
 * Login and sign-out stay open on purpose (the owner has to be able to sign in); admin actions use requireAdmin().
 */
const ACTIONS: Record<string, string[]> = {
  "src/app/(auth)/signup/actions.ts": ["signUp"],
  "src/app/(auth)/reset/actions.ts": ["requestReset", "updatePassword"],
  "src/app/(public)/contact/actions.ts": ["sendContact"],
  "src/app/account/book/actions.ts": ["loadSlots", "confirmBooking", "buyGroupPass", "bookWithGroupPass"],
  "src/app/account/bookings/actions.ts": ["cancelBooking"],
  "src/app/account/passes/actions.ts": ["cancelPass"],
  "src/app/account/children/[id]/agreement/actions.ts": ["signAgreement"],
  "src/app/account/children/actions.ts": ["addChild", "changeLevel"],
  "src/app/account/settings/actions.ts": ["setMarketingOptIn", "deleteMyAccount"],
};

describe.each(Object.entries(ACTIONS))("%s", (file, names) => {
  const src = readFileSync(file, "utf8");
  test.each(names)("%s refuses first while maintenance mode is on", (name) => {
    const m = new RegExp(`export async function ${name}\\(.*\\{\\n(.*)`).exec(src);
    expect(m, `${name} not found`).not.toBeNull();
    expect(m![1]).toMatch(/maintenanceRefusal\(\)/);
  });
});
