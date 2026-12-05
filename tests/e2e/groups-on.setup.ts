import { test as setup } from "@playwright/test";
import { setGroupsEnabled } from "./helpers";

// Runs once, before the "groups-*" projects (see playwright.config.ts). The matching teardown switches it off again.
setup("switch group sessions on", async () => {
  await setGroupsEnabled(true);
});
