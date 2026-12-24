import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const GUEST_ROUTE_PREFIXES = [
  "/calendar",
  "/focus",
  "/habits",
  "/settings",
  "/share",
  "/stats",
  "/api/webdav",
  "/api/telemetry",
] as const;

function isGuestAllowedRoute(pathname: string): boolean {
  if (pathname === "/") return true;
  return GUEST_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const isGuest = request.cookies.get("kanso_guest_mode")?.value === "true";
  const isGuestAllowed =
    isGuest && isGuestAllowedRoute(request.nextUrl.pathname);
  if (isGuestAllowed) {
    return supabaseResponse;
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Copy supabaseResponse cookies onto redirect() so the browser doesn't loop on a stale session.
  const redirectWithSupabaseCookies = (url: URL) => {
    const redirect = NextResponse.redirect(url);
    for (const cookie of supabaseResponse.cookies.getAll()) {
      redirect.cookies.set(cookie);
    }
    return redirect;
  };

  const redirectToLogin = () => {
    const loginUrl = new URL("/login", request.url);
    const destination = request.nextUrl.pathname + request.nextUrl.search;
    if (
      destination !== "/" &&
      !request.nextUrl.pathname.startsWith("/login") &&
      !request.nextUrl.pathname.startsWith("/signup")
    ) {
      loginUrl.searchParams.set("redirect", destination);
    }
    return redirectWithSupabaseCookies(loginUrl);
  };

  // Avoids an Auth-server round trip on every request.
  const { data, error } = await supabase.auth.getClaims();
  const user = data?.claims ?? null;

  // Distinct from AUTH_STANDALONE_ROUTES: gates server auth redirects, not client shell rendering.
  const isPublicRoute =
    request.nextUrl.pathname === "/login" ||
    request.nextUrl.pathname === "/signup" ||
    request.nextUrl.pathname === "/access-denied" ||
    request.nextUrl.pathname.startsWith("/auth/") ||
    // Uptime checks send no cookies.
    request.nextUrl.pathname === "/api/health" ||
    request.nextUrl.pathname === "/robots.txt";

  if (
    !user &&
    !isGuest &&
    request.nextUrl.searchParams.get("start") === "guest"
  ) {
    const cleanedUrl = request.nextUrl.clone();
    cleanedUrl.searchParams.delete("start");
    const redirect = redirectWithSupabaseCookies(cleanedUrl);
    redirect.cookies.set("kanso_guest_mode", "true", {
      path: "/",
      maxAge: 31536000,
      sameSite: "lax",
    });
    return redirect;
  }

  if (error && !isPublicRoute && !isGuestAllowed) {
    // Redirecting while offline creates an infinite loop.
    const isNetworkError =
      error.message?.toLowerCase().includes("fetch") ||
      error.status === 0 ||
      !error.status;

    if (isNetworkError) {
      return supabaseResponse;
    }

    await supabase.auth.signOut({ scope: "local" });
    return redirectToLogin();
  }

  if (!user && !isPublicRoute && !isGuestAllowed) {
    return redirectToLogin();
  }

  return supabaseResponse;
}
