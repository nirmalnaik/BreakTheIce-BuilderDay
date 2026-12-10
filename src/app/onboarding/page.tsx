import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Brand } from "@/components/brand";
import { ProfileForm } from "@/components/profile-form";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfig } from "@/lib/supabase/config";
import { safeGitHubData } from "@/lib/github";

async function Onboarding({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  if (!supabaseConfig()) redirect("/login");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.onboarded && (await searchParams).edit !== "1") redirect("/");
  return (
    <>
      <div className="eyebrow">
        {profile?.onboarded ? "A LITTLE MORE YOU" : "YOUR FIRST INTRODUCTION"}
      </div>
      <h1>
        {profile?.onboarded ? (
          "Keep your story current."
        ) : (
          <>
            Let’s put a person
            <br />
            <span className="serif-text">to the profile.</span>
          </>
        )}
      </h1>
      <p className="onboarding-description">
        The best connections start with something in common.
        <br />
        Give your future people a little something to go on.
      </p>
      {error && (
        <p role="alert" className="form-message form-error">
          We couldn’t load your profile. Check your connection and apply the
          Supabase migration before saving.
        </p>
      )}
      <ProfileForm
        profile={
          profile
            ? { ...profile, github_data: safeGitHubData(profile.github_data) }
            : null
        }
        githubAvailable={user.identities?.some(
          (identity) => identity.provider === "github",
        )}
      />
    </>
  );
}

export default function OnboardingPage(props: {
  searchParams: Promise<{ edit?: string }>;
}) {
  return (
    <main className="onboarding-shell">
      <header>
        <Brand />
        <Link href="/" className="back-link">
          <ArrowLeft size={16} /> Back to gatherings
        </Link>
      </header>
      <div className="onboarding-content">
        <Suspense fallback={<p>Getting your introduction ready…</p>}>
          <Onboarding {...props} />
        </Suspense>
      </div>
    </main>
  );
}
