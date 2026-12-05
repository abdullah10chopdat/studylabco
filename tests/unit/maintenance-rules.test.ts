import { describe, expect, test } from "vitest";
import { MAINTENANCE_ACTION_MESSAGE, staysUpDuringMaintenance } from "@/lib/maintenance-rules";

describe("which paths stay up during maintenance", () => {
  test.each([
    "/login",
    "/reset",
    "/auth/callback",
    "/admin",
    "/admin/settings",
    "/admin/mfa",
    "/api/cron/daily",
    "/api/calendar/abc123",
    "/api/admin/backup",
    "/robots.txt",
    "/maintenance",
    "/_next/static/chunk.js",
    "/icon.svg",
    "/apple-icon.png",
    "/manifest.webmanifest",
  ])("%s stays up", (path) => expect(staysUpDuringMaintenance(path)).toBe(true));

  test.each([
    "/",
    "/lessons",
    "/groups",
    "/contact",
    "/faq",
    "/signup",
    "/verify",
    "/account",
    "/account/book",
    "/account/bookings/123",
    "/sitemap.xml",
    "/api/other",
    "/login/extra",
    "/administrator",
    "/api/cron/other",
    "/authentic",
  ])("%s shows the maintenance page", (path) => expect(staysUpDuringMaintenance(path)).toBe(false));
});

test("the refusal wording", () => {
  expect(MAINTENANCE_ACTION_MESSAGE).toBe("The website is down for maintenance. Please try again soon.");
});
