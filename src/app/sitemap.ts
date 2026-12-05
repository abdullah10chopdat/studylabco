import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/email/config";
import { publicSettings } from "@/lib/public/data";
import { PUBLIC_PATHS } from "@/lib/public/meta";

// Group sessions can be switched on and off in Settings, so build this on request.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  // /groups redirects to /lessons while group sessions are switched off, so it is left out.
  const groupsOn = await publicSettings().then((s) => s.groupsEnabled, () => false);
  return PUBLIC_PATHS.filter((path) => groupsOn || path !== "/groups").map((path) => ({
    url: path === "/" ? `${base}/` : `${base}${path}`,
    changeFrequency: path === "/groups" ? "daily" : "monthly",
    priority: path === "/" ? 1 : path === "/lessons" ? 0.9 : 0.6,
  }));
}
