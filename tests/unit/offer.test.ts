import { describe, expect, test } from "vitest";
import { bannerStatusLine, lockActive, lockToGrant, formatLongDate, formatShortDate, isIsoDate, offerBannerVisible } from "@/lib/offer";

const on = { offerBannerText: "Opening offer: today's prices end 5 January.", offerEndsOn: "2027-01-05" };

describe("offerBannerVisible (London date, end date inclusive)", () => {
  test("shows on the last day, all day, in winter (GMT)", () => {
    expect(offerBannerVisible(on, new Date("2027-01-05T00:00:00Z"))).toBe(true);
    expect(offerBannerVisible(on, new Date("2027-01-05T23:59:59Z"))).toBe(true);
  });
  test("is gone from the first minute of the next London day", () => {
    expect(offerBannerVisible(on, new Date("2027-01-06T00:00:00Z"))).toBe(false);
    expect(offerBannerVisible(on, new Date("2027-01-06T09:00:00Z"))).toBe(false);
  });
  test("uses the London date, not the UTC date, in summer (BST is UTC+1)", () => {
    const summer = { ...on, offerEndsOn: "2027-06-10" };
    // 23:30 UTC on 10 June is 00:30 London on 11 June: over.
    expect(offerBannerVisible(summer, new Date("2027-06-10T23:30:00Z"))).toBe(false);
    // 22:59 UTC on 10 June is 23:59 London on 10 June: still on.
    expect(offerBannerVisible(summer, new Date("2027-06-10T22:59:00Z"))).toBe(true);
  });
  test("shows before the offer ends, and a long way before", () => {
    expect(offerBannerVisible(on, new Date("2026-12-07T09:00:00Z"))).toBe(true);
    expect(offerBannerVisible(on, new Date("2026-01-01T09:00:00Z"))).toBe(true);
  });
  test("needs both the text and the end date", () => {
    const now = new Date("2026-12-20T09:00:00Z");
    expect(offerBannerVisible({ ...on, offerBannerText: null }, now)).toBe(false);
    expect(offerBannerVisible({ ...on, offerBannerText: "   " }, now)).toBe(false);
    expect(offerBannerVisible({ ...on, offerEndsOn: null }, now)).toBe(false);
  });
});

describe("bannerStatusLine (the admin's line on the Opening offer card)", () => {
  test("says until when it shows", () => {
    expect(bannerStatusLine(on, new Date("2026-12-20T09:00:00Z"))).toBe("Banner showing until 5 Jan");
  });
  test("says not showing when over, empty or without a date", () => {
    expect(bannerStatusLine(on, new Date("2027-01-06T09:00:00Z"))).toBe("Banner not showing");
    expect(bannerStatusLine({ ...on, offerBannerText: null }, new Date("2026-12-20T09:00:00Z"))).toBe("Banner not showing");
    expect(bannerStatusLine({ ...on, offerEndsOn: null }, new Date("2026-12-20T09:00:00Z"))).toBe("Banner not showing");
  });
});

describe("dates", () => {
  test("isIsoDate accepts real calendar dates only", () => {
    expect(isIsoDate("2027-01-05")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2027-02-29")).toBe(false);
    expect(isIsoDate("2027-13-01")).toBe(false);
    expect(isIsoDate("5 Jan 2027")).toBe(false);
    expect(isIsoDate("")).toBe(false);
  });
  test("formats", () => {
    expect(formatShortDate("2027-01-05")).toBe("5 Jan");
    expect(formatLongDate("2027-04-11")).toBe("11 April 2027");
  });
});

describe("lockToGrant (what an Assessment booking earns)", () => {
  const s = { offerEndsOn: "2027-01-05", priceLockUntil: "2027-04-11", priceOneToOnePence: 2500, priceKs3OneToOnePence: 2000 };
  test("during the offer: the lock end date and today's 1-to-1 prices", () => {
    expect(lockToGrant(s, new Date("2026-12-10T10:00:00Z"))).toEqual({ until: "2027-04-11", gcsePence: 2500, ks3Pence: 2000 });
  });
  test("on the last day of the offer (London date) still grants", () => {
    expect(lockToGrant(s, new Date("2027-01-05T23:30:00Z"))).not.toBeNull();
  });
  test("the day after the offer does not", () => {
    expect(lockToGrant(s, new Date("2027-01-06T00:00:00Z"))).toBeNull();
  });
  test("needs both dates", () => {
    const now = new Date("2026-12-10T10:00:00Z");
    expect(lockToGrant({ ...s, priceLockUntil: null }, now)).toBeNull();
    expect(lockToGrant({ ...s, offerEndsOn: null }, now)).toBeNull();
  });
});

describe("lockActive", () => {
  test("covers the until date itself, not the day after", () => {
    expect(lockActive({ until: "2027-04-11" }, new Date("2027-04-11T20:00:00Z"))).toBe(true);
    expect(lockActive({ until: "2027-04-11" }, new Date("2027-04-12T00:00:00Z"))).toBe(false);
    expect(lockActive(null, new Date())).toBe(false);
  });
});
