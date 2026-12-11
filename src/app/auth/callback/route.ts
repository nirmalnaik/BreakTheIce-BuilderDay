import { type NextRequest, NextResponse } from "next/server";
import { authOrigin } from "@/lib/auth-origin";
import {
  classifyOAuthError,
  logAuthDiagnostic,
  type OAuthFailure,
} from "@/lib/auth-errors";
import { createRouteClient } from "@/lib/supabase/route";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const origin = authOrigin(request);
  const reference = crypto.randomUUID();
  const redirect = (path: string) =>
    NextResponse.redirect(new URL(path, origin), {
      status: 303,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "Referrer-Policy": "no-referrer",
      },
    });
  const fail = (error: OAuthFailure) => redirect(`/login?error=${error}`);
  const providerError = params.get("error_code") || params.get("error");
  if (providerError) {
    logAuthDiagnostic("provider_callback_error", reference, {
      code: providerError,
    });
    return fail(
      classifyOAuthError(providerError, params.get("error_description")),
    );
  }
  const code = params.get("code");
  if (!code) {
    logAuthDiagnostic("callback_code_missing", reference, { hasCode: false });
    return fail("oauth_error");
  }
  try {
    const route = createRouteClient(request, origin);
    if (!route.hasVerifier()) {
      logAuthDiagnostic("callback_verifier_missing", reference, {
        hasCode: true,
        hasVerifier: false,
      });
      return route.apply(fail("oauth_pkce"));
    }
    const { data, error } =
      await route.supabase.auth.exchangeCodeForSession(code);
    if (error) {
      logAuthDiagnostic("exchange_failed", reference, {
        code: error.code,
        status: error.status,
        hasCode: true,
        hasVerifier: true,
        cookieWrites: route.cookieWriteCount(),
      });
      return route.apply(fail(classifyOAuthError(error.code, error.message)));
    }
    if (!data.session || !data.user || !route.cookieWriteCount()) {
      logAuthDiagnostic("exchange_session_missing", reference, {
        cookieWrites: route.cookieWriteCount(),
      });
      return route.apply(fail("oauth_session"));
    }
    // Auth already verified this user during the code exchange. Read/repair only
    // their own profile using their new session and normal RLS, never an admin key.
    const profile = await route.supabase
      .from("profiles")
      .select("id,onboarded")
      .eq("id", data.user.id)
      .maybeSingle();
    if (profile.error) logAuthDiagnostic("profile_lookup_failed", reference);
    if (!profile.error && !profile.data) {
      const created = await route.supabase
        .from("profiles")
        .insert({ id: data.user.id, name: "" });
      if (created.error && created.error.code !== "23505")
        logAuthDiagnostic("profile_repair_failed", reference);
    }
    return route.apply(redirect(profile.data?.onboarded ? "/" : "/onboarding"));
  } catch {
    logAuthDiagnostic("callback_exception", reference);
    return fail("oauth_error");
  }
}

export async function POST(request: NextRequest) {
  // Optional fragment-error report from the login page. Never receive provider
  // descriptions, auth codes, session data or cookie values in this endpoint.
  if (request.headers.get("origin") !== authOrigin(request))
    return new NextResponse(null, { status: 403 });
  try {
    const text = await request.text();
    if (text.length > 512) return new NextResponse(null, { status: 413 });
    const body = JSON.parse(text);
    const failures = new Set([
      "oauth_cancelled",
      "oauth_pkce",
      "oauth_expired",
      "oauth_database",
      "oauth_config",
      "oauth_origin",
      "oauth_session",
      "oauth_error",
    ]);
    if (!failures.has(body.failure))
      return new NextResponse(null, { status: 400 });
    logAuthDiagnostic(
      `provider_fragment_${body.failure}`,
      crypto.randomUUID(),
      { code: body.code },
    );
    return new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return new NextResponse(null, { status: 400 });
  }
}
