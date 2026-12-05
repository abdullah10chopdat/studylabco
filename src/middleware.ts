import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { MAINTENANCE_ADMIN_HEADER, MAINTENANCE_RETRY_AFTER, staysUpDuringMaintenance } from "@/lib/maintenance-rules";

/**
 * How long one server instance remembers the maintenance switch. This is the delay before a change in Settings
 * reaches every page (up to 10 s per instance); it keeps the check to one tiny settings read per instance per
 * 10 s instead of one per request. Server actions and the booking services read the switch live, so nothing can
 * be booked or signed up once it is on, even before the pages catch up.
 */
const MAINTENANCE_CACHE_MS = 10_000;
let maintenanceCache: { on: boolean; at: number } | undefined;
/** Warn once per run of failures, not once per request. */
let failureLogged = false;

/** Reads settings.maintenance_mode (public-readable) over REST; on any failure keeps the last known value (default off). */
async function maintenanceOn(): Promise<boolean> {
  const now = Date.now();
  if (maintenanceCache && now - maintenanceCache.at < MAINTENANCE_CACHE_MS) return maintenanceCache.on;
  let on = maintenanceCache?.on ?? false;
  try {
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/settings?select=maintenance_mode&id=eq.1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      const rows = (await res.json()) as { maintenance_mode?: boolean }[];
      on = rows[0]?.maintenance_mode === true;
      failureLogged = false;
    } else if (!failureLogged) {
      failureLogged = true;
      console.warn(`maintenance check: settings read returned ${res.status}; keeping the last known value`);
    }
  } catch (err) {
    // Keep the last known value: a settings blip must not take the site down or bring it back up.
    if (!failureLogged) {
      failureLogged = true;
      console.warn("maintenance check: settings read failed; keeping the last known value", err);
    }
  }
  maintenanceCache = { on, at: now };
  return on;
}

/** Refreshes the Supabase session cookie on every request, guards /account/** and /admin/**, and serves the maintenance page. */
export async function middleware(request: NextRequest) {
  // Only this middleware may say "the viewer is the admin": drop any client-supplied value.
  // (Built when used, so a refreshed session cookie set on the request below is forwarded too.)
  const forward = (admin = false) => {
    const h = new Headers(request.headers);
    h.delete(MAINTENANCE_ADMIN_HEADER);
    if (admin) h.set(MAINTENANCE_ADMIN_HEADER, "1");
    return { headers: h };
  };
  let response = NextResponse.next({ request: forward() });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(toSet) {
          for (const { name, value } of toSet) request.cookies.set(name, value);
          response = NextResponse.next({ request: forward() });
          for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
        },
      },
    },
  );

  // getUser() validates the token with Supabase (getSession() would trust the cookie).
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname, search } = request.nextUrl;

  // Maintenance mode: everyone except a signed-in admin at aal2 gets the maintenance page (503) instead of the site.
  if (await maintenanceOn()) {
    if (!staysUpDuringMaintenance(pathname)) {
      // is_admin() is true only for role = 'admin' at aal2, evaluated by the database for this user's token.
      const isAdmin = user ? (await supabase.rpc("is_admin")).data === true : false;
      if (isAdmin) {
        const withHeader = NextResponse.next({ request: forward(true) });
        for (const cookie of response.cookies.getAll()) withHeader.cookies.set(cookie);
        response = withHeader;
      } else {
        // Server-action POSTs from a blocked path get the 503 too: the actions behind stay-up routes (login, reset)
        // post from stay-up paths, and sign-out is only offered to someone who can see the real page (the admin).
        const down = NextResponse.rewrite(new URL("/maintenance", request.url), {
          status: 503,
          headers: { "Retry-After": MAINTENANCE_RETRY_AFTER, "X-Robots-Tag": "noindex", "Cache-Control": "no-store" },
        });
        for (const cookie of response.cookies.getAll()) down.cookies.set(cookie);
        return down;
      }
    }
  } else if (pathname === "/maintenance") {
    // Not in maintenance: nothing to see here.
    return NextResponse.redirect(new URL("/", request.url));
  }

  const guarded = ["/account", "/admin"].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!user && guarded) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = `?next=${encodeURIComponent(pathname + search)}`;
    const redirect = NextResponse.redirect(login);
    // Keep any refreshed/cleared auth cookies on the redirect.
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
