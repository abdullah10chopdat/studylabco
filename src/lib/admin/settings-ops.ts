import "server-only";
import { randomBytes } from "node:crypto";
import { updatePrivateSettings, updateSettings } from "@/lib/settings";
import { parseMaintenanceInput, parseOfferInput, parseSettingsInput, type OfferErrors, type SettingsErrors, type SettingsFormInput } from "./settings-validation";
import { fail, type Failure } from "./result";

/** Saves and regenerates settings. The caller has passed requireAdmin(). */

export type SaveSettingsResult = { ok: true } | { ok: false; message: string; errors: SettingsErrors };

export async function saveSettings(input: SettingsFormInput): Promise<SaveSettingsResult> {
  if (!input || typeof input !== "object") return { ok: false, message: "Something was missing. Please refresh and try again.", errors: {} };
  const parsed = parseSettingsInput(input);
  if (!parsed.ok) return { ok: false, message: "Some settings need fixing. They are marked below.", errors: parsed.errors };
  try {
    // Maintenance mode has its own card and action (saveMaintenance): saving this form never changes it.
    // The Opening offer card does the same (saveOffer), so a stale form can never overwrite the banner or the lock date.
    const {
      maintenanceMode: _mode,
      maintenanceMessage: _message,
      offerBannerText: _banner,
      offerEndsOn: _ends,
      priceLockUntil: _lock,
      ...rest
    } = parsed.settings;
    void [_mode, _message, _banner, _ends, _lock];
    await updateSettings(rest);
    await updatePrivateSettings(parsed.priv);
  } catch (err) {
    console.error("admin: save settings failed", err);
    return { ok: false, message: "Something went wrong. Please try again.", errors: {} };
  }
  return { ok: true };
}

export type FeedTokenResult = { ok: true; token: string } | Failure;

/** A new random feed token; the old link stops working at once. */
export async function regenerateFeedToken(): Promise<FeedTokenResult> {
  try {
    const { calendarFeedToken } = await updatePrivateSettings({ calendarFeedToken: randomBytes(24).toString("hex") });
    return { ok: true, token: calendarFeedToken };
  } catch (err) {
    console.error("admin: regenerate feed token failed", err);
    return fail("Something went wrong. Please try again.");
  }
}


export type MaintenanceResult = { ok: true } | { ok: false; message: string };

/** Turns maintenance mode on or off and saves the optional message (at most 300 characters). */
export async function saveMaintenance(on: unknown, message: unknown): Promise<MaintenanceResult> {
  const parsed = parseMaintenanceInput(on, message);
  if (!parsed.ok) return parsed;
  try {
    await updateSettings({ maintenanceMode: parsed.on, maintenanceMessage: parsed.message });
  } catch (err) {
    console.error("admin: save maintenance failed", err);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
  return { ok: true };
}


export type OfferResult = { ok: true } | { ok: false; message: string; errors: OfferErrors };

/** Saves the Opening offer card: banner text, offer end date and price-lock end date (all optional). */
export async function saveOffer(bannerText: unknown, endsOn: unknown, lockUntil: unknown): Promise<OfferResult> {
  const parsed = parseOfferInput(bannerText, endsOn, lockUntil);
  if (!parsed.ok) return { ok: false, message: "Some of the offer settings need fixing. They are marked below.", errors: parsed.errors };
  try {
    await updateSettings({ offerBannerText: parsed.bannerText, offerEndsOn: parsed.endsOn, priceLockUntil: parsed.lockUntil });
  } catch (err) {
    console.error("admin: save offer failed", err);
    return { ok: false, message: "Something went wrong. Please try again.", errors: {} };
  }
  return { ok: true };
}
