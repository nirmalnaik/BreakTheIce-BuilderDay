"use client";

import { useState } from "react";
import { GitBranch as Github } from "lucide-react";

export function GitHubSignIn({ configured }: { configured: boolean }) {
  const [pending, setPending] = useState(false);
  return (
    <div className="github-signin">
      <form
        action="/auth/github"
        method="post"
        onSubmit={() => setPending(true)}
      >
        <button
          type="submit"
          className="button button-dark auth-submit"
          disabled={pending || !configured}
        >
          <Github size={18} />
          {pending ? "Opening GitHub…" : "Continue with GitHub"}
        </button>
      </form>
      <p className="field-hint">
        Sign in first. You choose whether to import your public GitHub work.
      </p>
      <div className="auth-divider">or continue with email</div>
    </div>
  );
}
