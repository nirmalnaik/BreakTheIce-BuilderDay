"use server";

import { createClient } from "@/lib/supabase/server";
import type { GitHubData } from "@/lib/types";

export async function importGitHubProfile(): Promise<{
  data?: GitHubData;
  error?: string;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Please sign in before importing." };
  const identity = user.identities?.find(
    (identity) => identity.provider === "github",
  );
  const username =
    identity?.identity_data?.user_name ||
    identity?.identity_data?.preferred_username;
  if (
    typeof username !== "string" ||
    !/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(username)
  )
    return { error: "Sign in with GitHub to import your public work." };
  try {
    // The user was verified above. The optional provider token is used only
    // server-side for GitHub's public endpoints to avoid shared-IP rate limits.
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const providerToken = session?.provider_token;
    // Public endpoints only. No provider token, private repos, or elevated OAuth scopes.
    const options = {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "BreakTheIce",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(providerToken ? { Authorization: `Bearer ${providerToken}` } : {}),
      },
      cache: "no-store" as const,
      signal: AbortSignal.timeout(10000),
    };
    const [profileResponse, reposResponse] = await Promise.all([
      fetch(
        `https://api.github.com/users/${encodeURIComponent(username)}`,
        options,
      ),
      fetch(
        `https://api.github.com/users/${encodeURIComponent(username)}/repos?sort=updated&per_page=30&type=owner`,
        options,
      ),
    ]);
    if (!profileResponse.ok || !reposResponse.ok)
      return {
        error:
          "GitHub is temporarily unavailable or rate-limited. You can fill in your profile manually.",
      };
    const profile = await profileResponse.json();
    const repos = await reposResponse.json();
    const repositories = (Array.isArray(repos) ? repos : [])
      .filter((repo) => !repo.private && !repo.fork)
      .slice(0, 8)
      .map((repo) => ({
        name: String(repo.name).slice(0, 100),
        description: String(repo.description || "").slice(0, 300),
        language:
          typeof repo.language === "string" ? repo.language.slice(0, 40) : null,
        url: `https://github.com/${username}/${encodeURIComponent(String(repo.name))}`,
      }));
    return {
      data: {
        username,
        name: String(profile.name || username).slice(0, 80),
        bio: String(profile.bio || "").slice(0, 1000),
        company: String(profile.company || "").slice(0, 100),
        url: `https://github.com/${username}`,
        repositories,
        languages: [
          ...new Set(
            repositories
              .map((repo) => repo.language)
              .filter((language): language is string => !!language),
          ),
        ].slice(0, 12),
      },
    };
  } catch {
    return {
      error:
        "We couldn’t reach GitHub. Your existing profile is safe; try again later.",
    };
  }
}
