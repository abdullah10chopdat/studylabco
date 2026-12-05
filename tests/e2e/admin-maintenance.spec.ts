import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createAdmin, createParent, login, serviceClient, totpCode, type Admin } from "./helpers";

/**
 * Maintenance mode (G2). Changes the shared settings row, so Playwright runs this file alone in the
 * "config-maintenance" project (see playwright.config.ts) and it always switches maintenance OFF at the end.
 * The middleware remembers the switch for up to 10 s, so checks that wait for a change poll.
 */

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const MESSAGE = "We are updating prices. Back by 6pm.";
const service = serviceClient();

async function setMaintenanceDb(on: boolean, message: string | null = null) {
  const { error } = await service.from("settings").update({ maintenance_mode: on, maintenance_message: message }).eq("id", 1);
  if (error) throw error;
}

let admin: Admin;
test.beforeAll(async () => {
  admin = await createAdmin();
});

// Always leave the site open, and wait until the middleware has noticed (so later projects never see a 503).
test.afterAll(async ({ request }) => {
  await setMaintenanceDb(false);
  await expect.poll(async () => (await request.get("/")).status(), { timeout: 30_000 }).toBe(200);
});

async function adminLogin(page: Page) {
  await login(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin\/mfa$/, { timeout: 20_000 });
  await page.getByLabel("6-digit code").fill(totpCode(admin.totpSecret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible({ timeout: 20_000 });
}

async function anonymous(browser: Browser) {
  const context = await browser.newContext({ baseURL: "http://localhost:3000" });
  return { context, page: await context.newPage() };
}

const down = (page: Page) => page.getByRole("heading", { name: "We're making some improvements" });

test.describe.serial("maintenance mode", () => {
  test("the card is at the top of Settings and needs a confirm step to turn on", async ({ page }) => {
    await adminLogin(page);
    await page.goto("/admin/settings");
    await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText("Maintenance mode");

    // The InfoTip explains what parents will see.
    await page.getByRole("button", { name: "More about Maintenance mode setting" }).click();
    await expect(page.getByText("Parents see a maintenance page and can't book, sign up or log in to their account.")).toBeVisible();

    await page.getByLabel("Message for parents (optional)").fill(MESSAGE);
    await page.getByRole("checkbox", { name: "Maintenance mode" }).click();
    // Not on yet: it asks first, and Cancel leaves it off.
    await expect(page.getByText("Take the website down for maintenance?")).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "Maintenance mode" })).not.toBeChecked();
    const { data: still } = await service.from("settings").select("maintenance_mode").eq("id", 1).single();
    expect(still?.maintenance_mode).toBe(false);

    await page.getByRole("checkbox", { name: "Maintenance mode" }).click();
    await page.getByRole("button", { name: "Yes, turn it on" }).click();
    await expect(page.getByText("Maintenance mode is on. Parents now see the maintenance page.")).toBeVisible();
    const { data } = await service.from("settings").select("maintenance_mode, maintenance_message").eq("id", 1).single();
    expect(data).toEqual({ maintenance_mode: true, maintenance_message: MESSAGE });
  });

  test("anonymous visitors get the maintenance page (503) everywhere except /login", async ({ browser }) => {
    const { context, page } = await anonymous(browser);
    try {
      const status = async (path: string) => (await context.request.get(path, { maxRedirects: 0 })).status();
      await expect.poll(() => status("/"), { timeout: 30_000 }).toBe(503);

      for (const path of ["/", "/lessons", "/account", "/signup", "/contact"]) {
        const res = await page.goto(path);
        expect(res?.status(), path).toBe(503);
        expect(res?.headers()["retry-after"], path).toBe("3600");
        expect(res?.headers()["x-robots-tag"], path).toContain("noindex");
        await expect(down(page), path).toBeVisible();
        await expect(page.getByText(MESSAGE)).toBeVisible();
        await expect(page.getByRole("link", { name: "studylabco123@gmail.com" })).toHaveAttribute("href", "mailto:studylabco123@gmail.com");
        // No navigation to other pages.
        await expect(page.getByRole("navigation")).toHaveCount(0);
        await expect(page.locator("a[href^='/']")).toHaveCount(0);
      }

      const login = await page.goto("/login");
      expect(login?.status()).toBe(200);
      await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();

      // Still working: reminders (refuse a missing secret, not the maintenance page), calendar feeds, robots, assets.
      expect(await status("/api/cron/daily")).toBe(401);
      expect(await status("/api/calendar/not-a-real-token")).not.toBe(503);
      expect(await status("/robots.txt")).toBe(200);

      // Password reset stays open, so the owner can never be locked out: the page loads and the request form works.
      const reset = await page.goto("/reset");
      expect(reset?.status()).toBe(200);
      await page.getByLabel("Email").fill("nobody@example.test");
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByText(/we.ve sent a link/i)).toBeVisible();
      expect(await status("/icon.svg")).toBe(200);
      expect(await status("/manifest.webmanifest")).toBe(200);
    } finally {
      await context.close();
    }
  });

  test("the default wording shows when there is no message", async ({ browser }) => {
    await setMaintenanceDb(true, null);
    const { context, page } = await anonymous(browser);
    try {
      await expect
        .poll(async () => {
          await page.goto("/");
          return page.getByText("Your bookings are safe and your lessons go ahead as planned.").isVisible();
        }, { timeout: 30_000 })
        .toBe(true);
    } finally {
      await context.close();
    }
    await setMaintenanceDb(true, MESSAGE);
  });

  test("a signed-in parent also lands on the maintenance page", async ({ browser }) => {
    // Sign up needs the site open: switch off, make the parent, switch on again.
    await setMaintenanceDb(false);
    const { context, page } = await anonymous(browser);
    try {
      await expect.poll(async () => (await context.request.get("/signup")).status(), { timeout: 30_000 }).toBe(200);
      await createParent(page);
      await setMaintenanceDb(true, MESSAGE);
      await expect
        .poll(async () => (await page.goto("/account"))?.status(), { timeout: 30_000 })
        .toBe(503);
      await expect(down(page)).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("the maintenance screen has no axe violations at phone and laptop sizes", async ({ browser }) => {
    const { context, page } = await anonymous(browser);
    try {
      for (const size of [
        { width: 393, height: 852 },
        { width: 1366, height: 768 },
      ]) {
        await page.setViewportSize(size);
        await expect.poll(async () => (await page.goto("/"))?.status(), { timeout: 30_000 }).toBe(503);
        await expect(down(page)).toBeVisible();
        const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        expect(results.violations, `${size.width}px`).toEqual([]);
        // Phone friendly: nothing wider than the screen.
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      }
    } finally {
      await context.close();
    }
  });

  test("the admin still sees the real site with a banner, and the admin pages a red one", async ({ page }) => {
    await adminLogin(page);
    const home = await page.goto("/");
    expect(home?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("We're making some improvements");
    await expect(page.getByText("Maintenance mode is on — parents see the maintenance page.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Turn it off in Settings." })).toHaveAttribute("href", "/admin/settings");
    const lessons = await page.goto("/lessons");
    expect(lessons?.status()).toBe(200);
    await expect(page.getByText("Maintenance mode is on — parents see the maintenance page.")).toBeVisible();

    await page.goto("/admin/settings");
    await expect(page.getByText("The website is in maintenance mode.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to Settings" })).toBeVisible();
    // The banners add nothing a screen reader or axe trips on.
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });

  test("a client cannot fake the admin header", async ({ browser }) => {
    const { context } = await anonymous(browser);
    try {
      const res = await context.request.get("/", { headers: { "x-maintenance-admin": "1" } });
      expect(res.status()).toBe(503);
    } finally {
      await context.close();
    }
  });

  test("turning it off is one click and restores the site", async ({ page, browser }) => {
    await adminLogin(page);
    await page.goto("/admin/settings");
    await expect(page.getByRole("checkbox", { name: "Maintenance mode" })).toBeChecked();
    await page.getByRole("checkbox", { name: "Maintenance mode" }).click();
    await expect(page.getByText("Maintenance mode is off. The website is open again.")).toBeVisible();
    const { data } = await service.from("settings").select("maintenance_mode").eq("id", 1).single();
    expect(data?.maintenance_mode).toBe(false);

    const { context, page: anon } = await anonymous(browser);
    try {
      await expect.poll(async () => (await context.request.get("/")).status(), { timeout: 30_000 }).toBe(200);
      await anon.goto("/");
      await expect(down(anon)).toHaveCount(0);
      await expect(anon.getByRole("heading", { level: 1 })).toBeVisible();
      // Visiting the maintenance URL directly while it is off goes home.
      await anon.goto("/maintenance");
      await expect(anon).toHaveURL(/localhost:3000\/$/);
    } finally {
      await context.close();
    }
    // The admin banner is gone too.
    await page.goto("/");
    await expect(page.getByText("Maintenance mode is on")).toHaveCount(0);
  });
});
