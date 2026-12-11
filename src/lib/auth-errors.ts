export type OAuthFailure =
  | "oauth_cancelled"
  | "oauth_pkce"
  | "oauth_expired"
  | "oauth_database"
  | "oauth_config"
  | "oauth_origin"
  | "oauth_session"
  | "oauth_error";

const knownCodes = new Set([
  "access_denied",
  "oauth_access_denied",
  "bad_oauth_state",
  "bad_oauth_callback",
  "oauth_provider_not_supported",
  "provider_disabled",
  "unexpected_failure",
  "server_error",
  "database_error",
  "flow_state_not_found",
  "flow_state_expired",
  "bad_code_verifier",
  "bad_code_verifier_verification",
  "pkce_verifier_not_found",
  "validation_failed",
  "invalid_grant",
  "session_not_found",
  "user_not_found",
  "over_request_rate_limit",
]);

export function safeAuthCode(value: unknown): string {
  return typeof value === "string" && knownCodes.has(value) ? value : "unknown";
}

export function classifyOAuthError(
  code: unknown,
  description: unknown,
): OAuthFailure {
  const safeCode = safeAuthCode(code);
  // Inspect only for classification. Never return or log provider descriptions.
  const message =
    typeof description === "string"
      ? description.slice(0, 2000).toLowerCase()
      : "";
  if (
    safeCode === "database_error" ||
    /database error|saving new user|profile initialization/.test(message)
  )
    return "oauth_database";
  if (["access_denied", "oauth_access_denied"].includes(safeCode))
    return "oauth_cancelled";
  if (
    [
      "bad_code_verifier",
      "bad_code_verifier_verification",
      "pkce_verifier_not_found",
    ].includes(safeCode) ||
    /code verifier|code_verifier/.test(message)
  )
    return "oauth_pkce";
  if (
    ["flow_state_expired", "flow_state_not_found", "invalid_grant"].includes(
      safeCode,
    )
  )
    return "oauth_expired";
  if (["provider_disabled", "oauth_provider_not_supported"].includes(safeCode))
    return "oauth_config";
  return "oauth_error";
}

export function authErrorMessage(error: string): string {
  const messages: Record<string, string> = {
    signout: "We couldn’t sign you out. Please try again.",
    confirmation:
      "That email confirmation link has expired or couldn’t be verified. Request a new confirmation, or sign in if you already confirmed your email.",
    oauth_cancelled:
      "GitHub sign-in was cancelled. You can try again or continue with email.",
    oauth_pkce:
      "GitHub sign-in lost its secure browser state. Start again in this same browser tab with cookies enabled.",
    oauth_expired:
      "This GitHub sign-in attempt expired or was already used. Please start a new sign-in.",
    oauth_database:
      "Supabase couldn’t save your GitHub account. The host needs to check the signup profile trigger and Supabase Auth logs before you retry.",
    oauth_config:
      "GitHub sign-in isn’t configured correctly. The host should check the GitHub provider and allowed callback URL in Supabase.",
    oauth_origin:
      "Please start GitHub sign-in from the same BreakTheIce address you’re using now. The host should check the production callback URL.",
    oauth_session:
      "GitHub sign-in returned without a usable session. Please start again from this browser.",
    oauth_error:
      "GitHub sign-in couldn’t be completed. Please try again, or continue with email. The host can check the safe OAuth diagnostics in Vercel logs.",
  };
  return messages[error] || "Sign-in couldn’t be completed. Please try again.";
}

export function logAuthDiagnostic(
  event: string,
  reference: string,
  details: {
    code?: unknown;
    status?: unknown;
    hasCode?: boolean;
    hasVerifier?: boolean;
    cookieWrites?: number;
  } = {},
) {
  // Never spread an Error, request, headers, query, cookie jar, or provider text.
  console.warn(
    "[breaktheice-auth]",
    JSON.stringify({
      event,
      reference,
      code: safeAuthCode(details.code),
      ...(typeof details.status === "number" &&
      details.status >= 100 &&
      details.status < 600
        ? { status: details.status }
        : {}),
      ...(typeof details.hasCode === "boolean"
        ? { hasCode: details.hasCode }
        : {}),
      ...(typeof details.hasVerifier === "boolean"
        ? { hasVerifier: details.hasVerifier }
        : {}),
      ...(typeof details.cookieWrites === "number"
        ? { cookieWrites: details.cookieWrites }
        : {}),
    }),
  );
}
