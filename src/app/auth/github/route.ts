import { type NextRequest, NextResponse } from "next/server";
import { authOrigin } from "@/lib/auth-origin";
import { classifyOAuthError, logAuthDiagnostic } from "@/lib/auth-errors";
import { createRouteClient } from "@/lib/supabase/route";

export async function POST(request: NextRequest) {
  const origin = authOrigin(request);
  const reference = crypto.randomUUID();
  const fail = (error: string) =>
    NextResponse.redirect(new URL(`/login?error=${error}`, origin), {
      status: 303,
      headers: {
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  if (request.headers.get("origin") !== origin) {
    logAuthDiagnostic("start_origin_mismatch", reference);
    return fail("oauth_origin");
  }
  try {
    const route = createRouteClient(request, origin);
    const { data, error } = await route.supabase.auth.signInWithOAuth({
      provider: "github",
      options: {
        redirectTo: `${origin}/auth/callback`,
        skipBrowserRedirect: true,
      },
    });
    if (error || !data.url) {
      logAuthDiagnostic("start_failed", reference, {
        code: error?.code,
        status: error?.status,
      });
      return route.apply(fail(classifyOAuthError(error?.code, error?.message)));
    }
    if (!route.hasVerifier()) {
      logAuthDiagnostic("start_verifier_missing", reference, {
        hasVerifier: false,
        cookieWrites: route.cookieWriteCount(),
      });
      return route.apply(fail("oauth_pkce"));
    }
    return route.apply(NextResponse.redirect(data.url, 303));
  } catch {
    logAuthDiagnostic("start_exception", reference);
    return fail("oauth_config");
  }
}
