import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { addDays, londonDateOf } from "../../src/lib/time";
import { createAdmin, createParent, deleteBookingsFor, login, seedChild, serviceClient, setBankDetails, totpCode, type Admin, type Parent } from "./helpers";

/**
 * The opening offer (G3): the Opening offer card, the site-wide banner and the family price lock.
 * It changes the shared settings row (banner on every public page, 1-to-1 prices), so Playwright runs this file alone
 * in the "config-offer" project (see playwright.config.ts) and it always puts the settings back.
 */

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const COOLING_OFF = /I want lessons to start within 14 days/;
const BANNER = "Opening offer: today's prices end soon. Book an Assessment by then to keep them until Easter.";
const service = serviceClient();

const today = londonDateOf(new Date());
const yesterday = addDays(today, -1);
const offerEnds = addDays(today, 10);
const lockUntil = addDays(today, 60);

async function setOfferDb(text: string | null, endsOn: string | null, lock: string | null) {
  const { error } = await service.from("settings").update({ offer_banner_text: text, offer_ends_on: endsOn, price_lock_until: lock }).eq("id", 1);
  if (error) throw error;
}
async function setOneToOnePrice(pence: number) {
  const { error } = await service.from("settings").update({ price_one_to_one_pence: pence }).eq("id", 1);
  if (error) throw error;
}

let admin: Admin;
test.beforeAll(async () => {
  admin = await createAdmin();
  await setBankDetails();
  await setOfferDb(null, null, null);
});
test.afterAll(async () => {
  await setOfferDb(null, null, null);
  await setOneToOnePrice(2500);
});

async function adminLogin(page: Page) {
  await login(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin\/mfa$/, { timeout: 20_000 });
  await page.getByLabel("6-digit code").fill(totpCode(admin.totpSecret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible({ timeout: 20_000 });
}

async function anonymous(browser: Browser, viewport = { width: 1366, height: 768 }) {
  const context = await browser.newContext({ baseURL: "http://localhost:3000", viewport });
  return { context, page: await context.newPage() };
}

const banner = (page: Page) => page.getByTestId("offer-banner");

test.describe.serial("opening offer", () => {
  test("the Opening offer card sits below Maintenance, explains each field and saves on its own", async ({ page }) => {
    await adminLogin(page);
    await page.goto("/admin/settings");
    const headings = await page.getByRole("heading", { level: 2 }).allTextContents();
    expect(headings.slice(0, 2)).toEqual(["Maintenance mode", "Opening offer"]);
    await expect(page.getByTestId("offer-status")).toHaveText("Banner not showing");

    await page.getByRole("button", { name: "More about Price lock end date" }).click();
    await expect(page.getByText("keeps today's 1-to-1 prices for every lesson up to and including this date")).toBeVisible();

    await page.getByLabel("Banner text", { exact: true }).fill(BANNER);
    await page.getByLabel("Offer end date", { exact: true }).fill(offerEnds);
    await page.getByLabel("Price lock end date", { exact: true }).fill(addDays(offerEnds, -1));
    await page.getByRole("button", { name: "Save opening offer" }).click();
    await expect(page.getByText("on or after the offer end date")).toBeVisible();
    const { data: unchanged } = await service.from("settings").select("offer_banner_text").eq("id", 1).single();
    expect(unchanged?.offer_banner_text).toBeNull();

    await page.getByLabel("Price lock end date", { exact: true }).fill(lockUntil);
    await page.getByRole("button", { name: "Save opening offer" }).click();
    await expect(page.getByText("Opening offer saved.")).toBeVisible();
    await expect(page.getByTestId("offer-status")).toHaveText(`Banner showing until ${formatLongShort(offerEnds)}`);
    const { data } = await service.from("settings").select("offer_banner_text, offer_ends_on, price_lock_until").eq("id", 1).single();
    expect(data).toEqual({ offer_banner_text: BANNER, offer_ends_on: offerEnds, price_lock_until: lockUntil });

    // The big settings form saves without touching it.
    await page.reload();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Settings saved.")).toBeVisible();
    const { data: after } = await service.from("settings").select("offer_banner_text, offer_ends_on").eq("id", 1).single();
    expect(after).toEqual({ offer_banner_text: BANNER, offer_ends_on: offerEnds });

    // Not on admin pages.
    await expect(banner(page)).toHaveCount(0);
  });

  test("the banner shows on Home with the offer active, links to Lessons and is readable on a phone", async ({ browser }) => {
    const { context, page } = await anonymous(browser, { width: 393, height: 852 });
    try {
      await page.goto("/");
      await expect(banner(page)).toBeVisible();
      await expect(banner(page)).toContainText(BANNER);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const link = banner(page).getByRole("link");
      await expect(link).toHaveAttribute("href", "/lessons");
      const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(axe.violations).toEqual([]);
      await link.click();
      await expect(page).toHaveURL(/\/lessons$/);
      await expect(banner(page)).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("it is gone when the offer ended yesterday, and still shows on the last day", async ({ browser }) => {
    const { context, page } = await anonymous(browser);
    try {
      await setOfferDb(BANNER, today, lockUntil);
      await page.goto("/");
      await expect(banner(page)).toBeVisible();

      await setOfferDb(BANNER, yesterday, lockUntil);
      for (const path of ["/", "/lessons", "/login"]) {
        await page.goto(path);
        await expect(page.getByRole("link", { name: /Book Assessment/ }).first()).toBeVisible();
        await expect(banner(page), path).toHaveCount(0);
      }

      // No text, or no end date: no banner either.
      await setOfferDb(null, offerEnds, lockUntil);
      await page.goto("/");
      await expect(banner(page)).toHaveCount(0);
      await setOfferDb(BANNER, offerEnds, lockUntil);
    } finally {
      await context.close();
    }
  });

  test("a family that books an Assessment during the offer keeps the opening price", async ({ browser, page }) => {
    const { context, page: parentPage } = await anonymous(browser);
    let parent: Parent | undefined;
    try {
      parent = await createParent(parentPage);
      const childId = await seedChild(parent.id, { firstName: "Sam" });
      await expect(banner(parentPage)).toBeVisible(); // also on parent pages

      // Book the Assessment through the wizard.
      await parentPage.goto("/account/book");
      await parentPage.getByRole("button", { name: /^Sam Parent/ }).click();
      await parentPage.getByRole("button", { name: /^Assessment Lesson/ }).click();
      await parentPage.getByRole("button", { name: /^At the tutor's place/ }).click();
      await parentPage.locator("[data-slot]").first().click();
      await expect(parentPage.getByRole("heading", { name: "Check and confirm" })).toBeVisible();
      await expect(parentPage.getByTestId("opening-offer-price")).toHaveCount(0);
      await parentPage.getByLabel(COOLING_OFF).check();
      await parentPage.getByRole("button", { name: "Confirm booking" }).click();
      await expect(parentPage).toHaveURL(/\/account\/bookings\//);

      // The lock was granted on the server, and the account home says so.
      const { data: lock } = await service.from("profiles").select("price_lock_until, locked_one_to_one_pence, locked_ks3_one_to_one_pence").eq("id", parent.id).single();
      expect(lock).toEqual({ price_lock_until: lockUntil, locked_one_to_one_pence: 2500, locked_ks3_one_to_one_pence: 2000 });
      await parentPage.goto("/account");
      await expect(parentPage.getByTestId("price-lock")).toHaveText(`Opening price kept until ${formatLong(lockUntil)} for 1-to-1 lessons`);

      // The admin sees it on the family page.
      await adminLogin(page);
      await page.goto(`/admin/families/${parent.id}`);
      await expect(page.getByTestId("family-price-lock")).toContainText(`Locked until ${formatLong(lockUntil)}`);
      await expect(page.getByTestId("family-price-lock")).toContainText("GCSE 1-to-1 £25");
      await expect(page.getByTestId("family-price-lock")).toContainText("KS3 1-to-1 £20");

      // Prices go up; the approved child still books a 1-to-1 at £25 and the review says why.
      await service.from("student_status").insert({ child_id: childId, assessment_completed_at: new Date().toISOString(), approved_at: new Date().toISOString() });
      await setOneToOnePrice(3000);
      await parentPage.goto("/account/book");
      await parentPage.getByRole("button", { name: /^Sam Parent/ }).click();
      await expect(parentPage.getByRole("button", { name: /^1-to-1 lesson/ })).toContainText("£25");
      await expect(parentPage.getByRole("button", { name: /^1-to-1 lesson/ })).toContainText("your opening offer price");
      await parentPage.getByRole("button", { name: /^1-to-1 lesson/ }).click();
      await parentPage.getByRole("button", { name: /^At the tutor's place/ }).click();
      await parentPage.locator("[data-slot]").nth(3).click();
      await expect(parentPage.getByText("1-to-1 lesson: £25")).toBeVisible();
      await expect(parentPage.getByTestId("opening-offer-price")).toBeVisible();
      await expect(parentPage.getByTestId("total")).toHaveText("£25");
      await parentPage.getByLabel(COOLING_OFF).check();
      await parentPage.getByRole("button", { name: "Confirm booking" }).click();
      await expect(parentPage).toHaveURL(/\/account\/bookings\//);
      const { data: booked } = await service.from("bookings").select("price_pence").eq("parent_id", parent.id).eq("kind", "one_to_one").single();
      expect(booked?.price_pence).toBe(2500);

      // The admin removes the lock; the parent no longer sees the message.
      await page.reload();
      await page.getByText("Change or remove the price lock").click();
      await page.getByRole("button", { name: "Remove price lock" }).click();
      await expect(page.getByTestId("family-price-lock")).toContainText("No price lock");
      await parentPage.goto("/account");
      await expect(parentPage.getByTestId("price-lock")).toHaveCount(0);

      // And grants one by hand, prefilled from Settings.
      // The panel stays open after the removal; open it only if it is closed.
      if (!(await page.getByLabel("Last lesson date covered").isVisible())) await page.getByText("Grant a price lock").click();
      await expect(page.getByLabel("Last lesson date covered")).toHaveValue(lockUntil);
      await expect(page.getByLabel("GCSE 1-to-1 price (£)")).toHaveValue("30");
      await page.getByRole("button", { name: "Grant price lock" }).click();
      await expect(page.getByTestId("family-price-lock")).toContainText("GCSE 1-to-1 £30");
    } finally {
      if (parent) await deleteBookingsFor(parent.id);
      await context.close();
    }
  });
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function formatLongShort(d: string): string {
  const [, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[m - 1]}`;
}
function formatLong(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${LONG_MONTHS[m - 1]} ${y}`;
}
