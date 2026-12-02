import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const isGuest = request.cookies.get("kanso_guest_mode")?.value === "true";
  if (isGuest) {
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
    const redirect = NextResponse.redirect(loginUrl);
    for (const cookie of supabaseResponse.cookies.getAll()) {
      redirect.cookies.set(cookie);
    }
    return redirect;
  };

  // Avoids an Auth-server round trip on every request.
  const { data, error } = await supabase.auth.getClaims();
  const user = data?.claims ?? null;

  const isPublicRoute =
    request.nextUrl.pathname === "/login" ||
    request.nextUrl.pathname === "/signup" ||
    request.nextUrl.pathname === "/access-denied" ||
    request.nextUrl.pathname.startsWith("/auth/") ||
    request.nextUrl.pathname === "/api/health" ||
    request.nextUrl.pathname === "/robots.txt";

  if (
    !user &&
    !isGuest &&
    request.nextUrl.searchParams.get("start") === "guest"
  ) {
    const cleanedUrl = request.nextUrl.clone();
    cleanedUrl.searchParams.delete("start");
    const redirect = NextResponse.redirect(cleanedUrl);
    for (const cookie of supabaseResponse.cookies.getAll()) {
      redirect.cookies.set(cookie);
    }
    redirect.cookies.set("kanso_guest_mode", "true", {
      path: "/",
      maxAge: 31536000,
      sameSite: "lax",
    });
    return redirect;
  }

  if (error && !isPublicRoute && !isGuest) {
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

  if (!user && !isPublicRoute && !isGuest) {
    return redirectToLogin();
  }

  return supabaseResponse;
}
