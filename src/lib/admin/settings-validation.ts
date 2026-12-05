import { isIsoDate, MAX_OFFER_BANNER } from "@/lib/offer";
import type { PrivateSettings, Settings } from "@/lib/types";

/** What the admin settings form posts: text and ticks exactly as typed. Money is in pounds. */
export interface SettingsFormInput {
  priceAssessment: string;
  priceOneToOne: string;
  priceGroup: string;
  priceSundayBundle: string;
  travelFee: string;
  tutorPlaceEnabled: boolean;
  homeVisitsEnabled: boolean;
  onlineEnabled: boolean;
  groupsEnabled: boolean;
  // Kept so the parser/round-trip covers them; saveSettings() never writes them (the Maintenance card owns them).
  maintenanceMode: boolean;
  maintenanceMessage: string;
  // Same for the Opening offer card (saveOffer): saveSettings() never writes these three either.
  offerBannerText: string;
  offerEndsOn: string;
  priceLockUntil: string;
  cancellationNoticeHours: string;
  bookingWindowDays: string;
  minNoticeHours: string;
  defaultGroupCapacity: string;
  homeVisitBufferMinutes: string;
  flagThreshold: string;
  allowedPostcodeDistricts: string;
  groupVenue: string;
  businessPhone: string;
  businessAddress: string;
  ownerName: string;
  priceKs3Assessment: string;
  priceKs3OneToOne: string;
  priceKs3Group: string;
  lateFeePercent: string;
  passKs36: string;
  passKs310: string;
  passGcse6: string;
  passGcse10: string;
  passValidityMonths: string;
  passMinNoticeDays: string;
  bankAccountName: string;
  bankSortCode: string;
  bankAccountNumber: string;
  teachingAddress: string;
  meetingLink: string;
}

export type SettingsErrors = Partial<Record<keyof SettingsFormInput, string>>;

export type ParsedSettings =
  | { ok: true; settings: Settings; priv: Omit<PrivateSettings, "calendarFeedToken"> }
  | { ok: false; errors: SettingsErrors };

const SORT_CODE = /^\d{2}-?\d{2}-?\d{2}$/;
const ACCOUNT_NUMBER = /^\d{8}$/;
const DISTRICT = /^[A-Z]{1,2}\d[A-Z\d]?$/;
const MAX_TEXT = 300;
const MAX_OWNER_NAME = 80;
export const MAX_MAINTENANCE_MESSAGE = 300;

/** "25", "25.5" or "25.50" -> pence, or null. No floating point. */
export function poundsToPence(text: string): number | null {
  const m = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || 0);
}

export function parseSettingsInput(input: SettingsFormInput): ParsedSettings {
  const errors: SettingsErrors = {};
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const money = (key: keyof SettingsFormInput, label: string): number => {
    const p = poundsToPence(str(input[key]));
    if (p === null) {
      errors[key] = `${label} must be an amount in pounds, like 25 or 25.50.`;
      return 0;
    }
    return p;
  };
  const whole = (key: keyof SettingsFormInput, label: string, min: number, max: number): number => {
    const t = str(input[key]);
    const n = Number(t);
    if (!/^\d{1,5}$/.test(t) || n < min || n > max) {
      errors[key] = `${label} must be a whole number from ${min} to ${max}.`;
      return min;
    }
    return n;
  };
  const optional = (key: keyof SettingsFormInput, label: string): string | null => {
    const t = str(input[key]);
    if (t.length > MAX_TEXT) errors[key] = `${label} is too long (${MAX_TEXT} characters at most).`;
    return t === "" ? null : t;
  };

  const ownerName = (): string | null => {
    const t = str(input.ownerName).replace(/\s+/g, " ");
    if (t.length > MAX_OWNER_NAME) errors.ownerName = `The owner's name is too long (${MAX_OWNER_NAME} characters at most).`;
    return t === "" ? null : t;
  };

  const maintenanceMessage = (): string | null => {
    const t = str(input.maintenanceMessage);
    if (t.length > MAX_MAINTENANCE_MESSAGE) {
      errors.maintenanceMessage = `The maintenance message is too long (${MAX_MAINTENANCE_MESSAGE} characters at most).`;
    }
    return t === "" ? null : t;
  };

  const offer = parseOfferInput(input.offerBannerText, input.offerEndsOn, input.priceLockUntil);
  if (!offer.ok) {
    if (offer.errors.bannerText) errors.offerBannerText = offer.errors.bannerText;
    if (offer.errors.endsOn) errors.offerEndsOn = offer.errors.endsOn;
    if (offer.errors.lockUntil) errors.priceLockUntil = offer.errors.lockUntil;
  }

  const districts = str(input.allowedPostcodeDistricts)
    .split(/[\s,]+/)
    .map((d) => d.toUpperCase())
    .filter(Boolean);
  if (districts.some((d) => !DISTRICT.test(d))) {
    errors.allowedPostcodeDistricts = "Use postcode districts like BB1 or BB2, separated by commas.";
  }

  const sortRaw = str(input.bankSortCode);
  let sortCode: string | null = null;
  if (sortRaw) {
    if (SORT_CODE.test(sortRaw)) sortCode = sortRaw.replace(/-/g, "").replace(/(\d{2})(\d{2})(\d{2})/, "$1-$2-$3");
    else errors.bankSortCode = "A sort code is six digits, like 12-34-56.";
  }
  const accountRaw = str(input.bankAccountNumber);
  if (accountRaw && !ACCOUNT_NUMBER.test(accountRaw)) errors.bankAccountNumber = "An account number is eight digits.";

  const link = str(input.meetingLink);
  if (link) {
    let ok = false;
    try {
      ok = ["http:", "https:"].includes(new URL(link).protocol);
    } catch {
      ok = false;
    }
    if (!ok) errors.meetingLink = "Enter a full link starting with https://.";
  }

  const settings: Settings = {
    priceAssessmentPence: money("priceAssessment", "The assessment price"),
    priceOneToOnePence: money("priceOneToOne", "The 1-to-1 price"),
    priceGroupPence: money("priceGroup", "The group price"),
    priceSundayBundlePence: money("priceSundayBundle", "The Sunday bundle price"),
    travelFeePence: money("travelFee", "The travel fee"),
    onlineEnabled: input.onlineEnabled === true,
    homeVisitsEnabled: input.homeVisitsEnabled === true,
    tutorPlaceEnabled: input.tutorPlaceEnabled === true,
    cancellationNoticeHours: whole("cancellationNoticeHours", "Cancellation notice", 0, 720),
    bookingWindowDays: whole("bookingWindowDays", "The booking window", 1, 365),
    minNoticeHours: whole("minNoticeHours", "Minimum notice", 0, 720),
    defaultGroupCapacity: whole("defaultGroupCapacity", "The default group size", 1, 100),
    homeVisitBufferMinutes: whole("homeVisitBufferMinutes", "The home visit buffer", 0, 240),
    allowedPostcodeDistricts: districts,
    flagThreshold: whole("flagThreshold", "The flag threshold", 1, 100),
    groupVenue: optional("groupVenue", "The group venue"),
    businessPhone: optional("businessPhone", "The business phone"),
    businessAddress: optional("businessAddress", "The business address"),
    ownerName: ownerName(),
    priceKs3AssessmentPence: money("priceKs3Assessment", "The KS3 assessment price"),
    priceKs3OneToOnePence: money("priceKs3OneToOne", "The KS3 1-to-1 price"),
    priceKs3GroupPence: money("priceKs3Group", "The KS3 group price"),
    lateFeePercent: whole("lateFeePercent", "The late cancellation fee", 0, 100),
    passPrices: {
      KS3: { "6": money("passKs36", "The KS3 6-session pass price"), "10": money("passKs310", "The KS3 10-session pass price") },
      GCSE: { "6": money("passGcse6", "The GCSE 6-session pass price"), "10": money("passGcse10", "The GCSE 10-session pass price") },
    },
    passValidityMonths: whole("passValidityMonths", "Pass validity", 1, 24),
    passMinNoticeDays: whole("passMinNoticeDays", "Pass booking notice", 0, 30),
    groupsEnabled: input.groupsEnabled === true,
    maintenanceMode: input.maintenanceMode === true,
    maintenanceMessage: maintenanceMessage(),
    offerBannerText: offer.ok ? offer.bannerText : null,
    offerEndsOn: offer.ok ? offer.endsOn : null,
    priceLockUntil: offer.ok ? offer.lockUntil : null,
  };
  const priv = {
    bankAccountName: optional("bankAccountName", "The account name"),
    bankSortCode: sortCode,
    bankAccountNumber: accountRaw || null,
    teachingAddress: optional("teachingAddress", "The teaching address"),
    meetingLink: link || null,
  };

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, settings, priv };
}

/** The maintenance card's own input: the switch and the optional message (300 characters at most). */
export function parseMaintenanceInput(
  on: unknown,
  message: unknown,
): { ok: true; on: boolean; message: string | null } | { ok: false; message: string } {
  const text = typeof message === "string" ? message.trim() : "";
  if (text.length > MAX_MAINTENANCE_MESSAGE) {
    return { ok: false, message: `The maintenance message is too long (${MAX_MAINTENANCE_MESSAGE} characters at most).` };
  }
  return { ok: true, on: on === true, message: text === "" ? null : text };
}

export type OfferErrors = { bannerText?: string; endsOn?: string; lockUntil?: string };

/**
 * The Opening offer card's input: the banner text (160 characters at most), the last day the offer banner shows and
 * the last lesson date the price lock covers. Empty means unset. Dates are real YYYY-MM-DD dates, and the lock may
 * not end before the offer does.
 */
export function parseOfferInput(
  bannerText: unknown,
  endsOn: unknown,
  lockUntil: unknown,
): { ok: true; bannerText: string | null; endsOn: string | null; lockUntil: string | null } | { ok: false; errors: OfferErrors } {
  const t = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const text = t(bannerText);
  const end = t(endsOn);
  const lock = t(lockUntil);
  const errors: OfferErrors = {};
  if (text.length > MAX_OFFER_BANNER) errors.bannerText = `The banner text is too long (${MAX_OFFER_BANNER} characters at most).`;
  if (end && !isIsoDate(end)) errors.endsOn = "The offer end date must be a real date.";
  if (lock && !isIsoDate(lock)) errors.lockUntil = "The price lock end date must be a real date.";
  if (!errors.endsOn && !errors.lockUntil && end && lock && lock < end) {
    errors.lockUntil = "The price lock end date must be on or after the offer end date.";
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, bannerText: text === "" ? null : text, endsOn: end === "" ? null : end, lockUntil: lock === "" ? null : lock };
}

export function settingsToFormInput(s: Settings, p: PrivateSettings): SettingsFormInput {
  const pounds = (pence: number) => (pence % 100 === 0 ? String(pence / 100) : (pence / 100).toFixed(2));
  return {
    priceAssessment: pounds(s.priceAssessmentPence),
    priceOneToOne: pounds(s.priceOneToOnePence),
    priceGroup: pounds(s.priceGroupPence),
    priceSundayBundle: pounds(s.priceSundayBundlePence),
    travelFee: pounds(s.travelFeePence),
    tutorPlaceEnabled: s.tutorPlaceEnabled,
    homeVisitsEnabled: s.homeVisitsEnabled,
    onlineEnabled: s.onlineEnabled,
    groupsEnabled: s.groupsEnabled,
    maintenanceMode: s.maintenanceMode,
    maintenanceMessage: s.maintenanceMessage ?? "",
    offerBannerText: s.offerBannerText ?? "",
    offerEndsOn: s.offerEndsOn ?? "",
    priceLockUntil: s.priceLockUntil ?? "",
    cancellationNoticeHours: String(s.cancellationNoticeHours),
    bookingWindowDays: String(s.bookingWindowDays),
    minNoticeHours: String(s.minNoticeHours),
    defaultGroupCapacity: String(s.defaultGroupCapacity),
    homeVisitBufferMinutes: String(s.homeVisitBufferMinutes),
    flagThreshold: String(s.flagThreshold),
    allowedPostcodeDistricts: s.allowedPostcodeDistricts.join(", "),
    groupVenue: s.groupVenue ?? "",
    businessPhone: s.businessPhone ?? "",
    businessAddress: s.businessAddress ?? "",
    ownerName: s.ownerName ?? "",
    priceKs3Assessment: pounds(s.priceKs3AssessmentPence),
    priceKs3OneToOne: pounds(s.priceKs3OneToOnePence),
    priceKs3Group: pounds(s.priceKs3GroupPence),
    lateFeePercent: String(s.lateFeePercent),
    passKs36: pounds(s.passPrices.KS3["6"]),
    passKs310: pounds(s.passPrices.KS3["10"]),
    passGcse6: pounds(s.passPrices.GCSE["6"]),
    passGcse10: pounds(s.passPrices.GCSE["10"]),
    passValidityMonths: String(s.passValidityMonths),
    passMinNoticeDays: String(s.passMinNoticeDays),
    bankAccountName: p.bankAccountName ?? "",
    bankSortCode: p.bankSortCode ?? "",
    bankAccountNumber: p.bankAccountNumber ?? "",
    teachingAddress: p.teachingAddress ?? "",
    meetingLink: p.meetingLink ?? "",
  };
}
