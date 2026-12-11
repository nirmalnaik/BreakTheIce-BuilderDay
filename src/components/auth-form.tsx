"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, LockKeyhole } from "lucide-react";
import { authenticate } from "@/app/actions";
import { GitHubSignIn } from "./github-sign-in";
import {
  authErrorMessage,
  classifyOAuthError,
  safeAuthCode,
} from "@/lib/auth-errors";

function Credentials({
  signup,
  configured,
}: {
  signup: boolean;
  configured: boolean;
}) {
  const [state, action, pending] = useActionState(authenticate, {});
  const [showPassword, setShowPassword] = useState(false);
  return (
    <form action={action} className="auth-form">
      <input type="hidden" name="mode" value={signup ? "signup" : "login"} />
      <label>
        Email address
        <input
          className="form-input"
          type="email"
          name="email"
          placeholder="you@somewhere.com"
          autoComplete="email"
          required
          maxLength={254}
        />
      </label>
      <label>
        Password
        <div className="password-field">
          <input
            className="form-input"
            type={showPassword ? "text" : "password"}
            name="password"
            placeholder={signup ? "At least 8 characters" : "Your password"}
            minLength={8}
            maxLength={128}
            autoComplete={signup ? "new-password" : "current-password"}
            required
          />
          <button
            type="button"
            className="icon-button"
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
      </label>
      {state.error && (
        <p className="form-message form-error" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="form-message form-success" role="status">
          {state.success}
        </p>
      )}
      {!configured && (
        <p className="form-message">
          Supabase needs to be connected before you can sign in. Demo mode is
          ready to explore.
        </p>
      )}
      <button
        className="button button-primary auth-submit"
        disabled={pending || !configured}
      >
        {pending
          ? "One moment…"
          : signup
            ? "Let’s get acquainted"
            : "Good to see you again"}
        <ArrowRight size={17} />
      </button>
      <p className="auth-privacy">
        <LockKeyhole size={13} /> Your email stays private. Your connections
        stay human.
      </p>
    </form>
  );
}

export function AuthForm({
  configured,
  error,
}: {
  configured: boolean;
  error?: string;
}) {
  const [signup, setSignup] = useState(true);
  useEffect(() => {
    // Some Supabase provider failures are returned in a URL fragment, which the
    // server cannot see. HTTP redirects preserve that fragment. Classify it
    // here, then discard it; send only allowlisted categories to diagnostics.
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const providerError = fragment.get("error_code") || fragment.get("error");
    if (!providerError) return;
    const failure = classifyOAuthError(
      providerError,
      fragment.get("error_description"),
    );
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search,
    );
    navigator.sendBeacon?.(
      "/auth/callback",
      JSON.stringify({ failure, code: safeAuthCode(providerError) }),
    );
    window.location.replace(`/login?error=${failure}`);
  }, []);
  return (
    <>
      <div className="eyebrow">YOUR NEXT HELLO STARTS HERE</div>
      <h1>
        {signup ? (
          <>
            New faces.
            <br />
            <span className="serif-text">Familiar feeling.</span>
          </>
        ) : (
          <>
            Welcome back.
            <br />
            <span className="serif-text">Your people await.</span>
          </>
        )}
      </h1>
      <p className="auth-description">
        A few good connections can change everything.
        <br />
        Let’s find yours.
      </p>
      <GitHubSignIn configured={configured} />
      <div className="auth-tabs">
        <button
          aria-pressed={signup}
          className={signup ? "active" : ""}
          onClick={() => setSignup(true)}
        >
          Create an account
        </button>
        <button
          aria-pressed={!signup}
          className={!signup ? "active" : ""}
          onClick={() => setSignup(false)}
        >
          Sign in
        </button>
      </div>
      {error && (
        <p role="alert" className="form-message form-error">
          {authErrorMessage(error)}
        </p>
      )}
      <Credentials
        key={String(signup)}
        signup={signup}
        configured={configured}
      />
      <div className="auth-demo">
        Just looking around?{" "}
        <Link href="/?demo=1">
          Take a demo tour <ArrowRight size={14} />
        </Link>
      </div>
    </>
  );
}
