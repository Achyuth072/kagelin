import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    // Bypassing session middleware prevents /login redirects that break SW precache and Firefox worker loading.
    "/((?!_next/static|_next/image|favicon.ico|sw.js|robots.txt|.*\\.(?:js|map|svg|png|jpg|jpeg|gif|webp|json|wasm|html)$).*)",
  ],
};
