import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

/**
 * While maintenance mode is on every parent/public server action must refuse, server-side. The middleware only covers
 * pages, and an action can be called directly, so each one asks maintenanceRefusal() before doing anything else.
 * Every "use server" file under src/ is discovered automatically (admin actions use requireAdmin() instead and have
 * their own guard test), so a new parent action without the guard fails here.
 */
const ALLOWED_OPEN = new Set([
  "logIn", // the owner has to be able to sign in
  "signOut",
  "requestReset", // password reset stays open so the owner can always get back in; writes no booking/account data
  "updatePassword",
]);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}

const ACTION_FILES = files("src")
  .map((f) => f.split("\\").join("/"))
  .filter((f) => !f.startsWith("src/app/admin/") && readFileSync(f, "utf8").startsWith('"use server"'));

test("finds the parent and public action files", () => {
  expect(ACTION_FILES.length).toBeGreaterThanOrEqual(10);
  expect(ACTION_FILES).toContain("src/app/account/book/actions.ts");
});

describe.each(ACTION_FILES)("%s", (file) => {
  const src = readFileSync(file, "utf8");
  const fns = [...src.matchAll(/export async function (\w+)\([^]*?\{\n(.*)/g)].filter((m) => !ALLOWED_OPEN.has(m[1]));
  test("exports at least one action", () => {
    expect([...src.matchAll(/export async function (\w+)/g)].length).toBeGreaterThan(0);
  });
  test.each(fns.map((m) => [m[1], m[2]]))("%s refuses first while maintenance mode is on", (_name, firstLine) => {
    expect(firstLine).toMatch(/maintenanceRefusal\(\)/);
  });
});
