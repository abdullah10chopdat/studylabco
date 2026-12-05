import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createParent, deleteBookingsFor, seedChild, setBankDetails, type Parent } from "./helpers";

/**
 * Group sessions are switched off (the launch default): parents see 1-to-1 lessons only.
 * Read-only against settings; the "on" behaviour is in the tests tagged @groups (run in the
 * "groups-*" projects) and in admin-config.spec.ts, which run later.
 */

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** Any mention of a group, group pass or bundle ("year groups" is about schooling, not group sessions). */
const GROUPISH = /(?<!year )\bgroups?\b|\bpass(?:es)?\b|\bbundles?\b/i;

/** Every character a visitor, a screen reader or a closed <details> could get, minus scripts. */
async function mainText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const main = (document.querySelector("main") ?? document.body).cloneNode(true) as HTMLElement;
    for (const el of main.querySelectorAll("script, style, template, noscript")) el.remove();
    const labels = [...main.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label") ?? "").join(" ");
    return `${main.textContent ?? ""} ${labels}`;
  });
}

let parent: Parent | undefined;
test.beforeAll(setBankDetails);
test.afterEach(async () => {
  if (parent) await deleteBookingsFor(parent.id);
  parent = undefined;
});

test.describe("groups switched off", () => {
  test("no Group Sessions link in the header or footer", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Group Sessions" })).toHaveCount(0);
    await expect(page.locator('a[href="/groups"]')).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Lessons & Pricing" }).first()).toBeVisible();
  });

  test("/groups redirects (307) to /lessons", async ({ page, request }) => {
    const res = await request.get("/groups", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(new URL(res.headers().location, "http://localhost:3000").pathname).toBe("/lessons");
    await page.goto("/groups");
    await expect(page).toHaveURL(/\/lessons$/);
  });

  test("the sitemap leaves /groups out", async ({ request }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    expect(xml).toContain("/lessons");
    expect(xml).not.toMatch(/\/groups</);
  });

  test("Lessons & Pricing shows only Assessment and 1-to-1, with no group or pass wording", async ({ page }) => {
    await page.goto("/lessons");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await mainText(page)).not.toMatch(GROUPISH);
    await expect(page.getByTestId("price-sunday-bundle")).toHaveCount(0);
    await expect(page.getByText("Assessment Lesson").first()).toBeVisible();
    await expect(page.getByText("1-to-1").first()).toBeVisible();
  });

  test("home has no group or pass wording and no upcoming-groups section", async ({ page }) => {
    await page.goto("/");
    expect(await mainText(page)).not.toMatch(GROUPISH);
  });

  test("Q&A, Terms and Refund Policy have no group or pass wording, but keep the late fee and cooling-off", async ({ page }) => {
    for (const path of ["/faq", "/terms", "/refunds"]) {
      await page.goto(path);
      expect(await mainText(page), path).not.toMatch(GROUPISH);
    }
    await page.goto("/faq");
    expect(await mainText(page)).toMatch(/50%/);
    await page.goto("/terms");
    expect(await mainText(page)).toMatch(/cooling-off|14 days/i);
    await page.goto("/refunds");
    expect(await mainText(page)).toMatch(/credit/i);
  });

  test("public pages that changed have no axe violations", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const path of ["/", "/lessons", "/faq", "/terms", "/refunds"]) {
      await page.goto(path);
      const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(axe.violations, path).toEqual([]);
    }
  });

  test("wizard: an unapproved child is offered only the Assessment Lesson", async ({ page }) => {
    parent = await createParent(page);
    await seedChild(parent.id, { firstName: "Sam" });
    await page.goto("/account/book");
    await page.getByRole("button", { name: /^Sam Parent/ }).click();
    await expect(page.getByRole("button", { name: /^Assessment Lesson/ })).toBeVisible();
    expect(await mainText(page)).not.toMatch(GROUPISH);
  });

  test("wizard: an approved child is offered only 1-to-1, at both levels, with no group wording", async ({ page }) => {
    parent = await createParent(page);
    await seedChild(parent.id, { firstName: "Gus", approved: true });
    await seedChild(parent.id, { firstName: "Kay", approved: true, ks3: true });
    for (const [name, price] of [["Gus", "£25"], ["Kay", "£20"]] as const) {
      await page.goto("/account/book");
      await page.getByRole("button", { name: new RegExp(`^${name} Parent`) }).click();
      await expect(page.getByRole("button", { name: new RegExp(`^1-to-1 lesson.*${price}`) })).toBeVisible();
      for (const t of [/^Group session/, /^Sunday bundle/, /^Group pass/, /^Assessment Lesson/]) {
        await expect(page.getByRole("button", { name: t })).toHaveCount(0);
      }
      expect(await mainText(page), name).not.toMatch(GROUPISH);
      await expect(page.locator("body")).not.toContainText(/online/i);
      const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(axe.violations, name).toEqual([]);
    }
  });

  test("a pass link while groups are off explains it and still offers 1-to-1", async ({ page }) => {
    parent = await createParent(page);
    await seedChild(parent.id, { firstName: "Gus", approved: true });
    await page.goto("/account/book?pass=00000000-0000-0000-0000-000000000000");
    await expect(page.getByTestId("groups-unavailable")).toContainText("Group sessions aren't available at the moment.");
    await page.getByRole("button", { name: /^Gus Parent/ }).click();
    await expect(page.getByRole("button", { name: /^1-to-1 lesson/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Group pass/ })).toHaveCount(0);
  });

  test("dashboard does not offer a group pass", async ({ page }) => {
    parent = await createParent(page);
    await seedChild(parent.id, { firstName: "Gus", approved: true });
    await page.goto("/account");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /Buy a group pass/ })).toHaveCount(0);
    expect(await mainText(page)).not.toMatch(GROUPISH);
  });
});
