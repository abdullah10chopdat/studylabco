import { test as teardown } from "@playwright/test";
import { setGroupsEnabled } from "./helpers";

// Runs after every "groups-*" project has finished, even if some of their tests failed.
teardown("switch group sessions back off", async () => {
  await setGroupsEnabled(false);
});
