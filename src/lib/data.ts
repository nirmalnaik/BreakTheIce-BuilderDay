import { createClient } from "@/lib/supabase/server";
import { supabaseConfig } from "@/lib/supabase/config";
import type { DashboardData } from "./types";
import { safeGitHubData } from "./github";

export async function getDashboard(): Promise<DashboardData> {
  const empty: DashboardData = {
    profile: null,
    userId: null,
    events: [],
    attendance: [],
    people: [],
    connections: [],
  };
  if (!supabaseConfig())
    return {
      ...empty,
      error:
        "Connect Supabase to start your community, or take a look around in demo mode.",
    };
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError && authError.name !== "AuthSessionMissingError")
      return {
        ...empty,
        error: "We couldn’t check your session. Please try signing in again.",
      };
    const events = await supabase
      .from("events")
      .select("*")
      .gte("starts_at", new Date().toISOString())
      .order("starts_at")
      .limit(50);
    if (events.error)
      return {
        ...empty,
        userId: user?.id ?? null,
        error:
          "We couldn’t load events. Check your connection and make sure the Supabase migration has been applied.",
      };
    if (!user) return { ...empty, events: events.data ?? [] };
    const [profiles, attendance, connections, notes] = await Promise.all([
      supabase.from("profiles").select("*"),
      events.data?.length
        ? supabase
            .from("event_attendees")
            .select("*")
            .in(
              "event_id",
              events.data.map((event) => event.id),
            )
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from("connections")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase.from("connection_notes").select("*"),
    ]);
    const people = (profiles.data ?? []).map((profile) => ({
      ...profile,
      github_data: safeGitHubData(profile.github_data),
    }));
    return {
      userId: user.id,
      profile: people.find((profile) => profile.id === user.id) ?? null,
      events: events.data ?? [],
      attendance: attendance.data ?? [],
      people,
      connections: connections.data ?? [],
      notes: notes.data ?? [],
      error:
        profiles.error || attendance.error || connections.error
          ? "Some community details couldn’t load. Please refresh and try again."
          : undefined,
    };
  } catch {
    return {
      ...empty,
      error:
        "We couldn’t reach your community. Please check your connection and Supabase configuration.",
    };
  }
}
