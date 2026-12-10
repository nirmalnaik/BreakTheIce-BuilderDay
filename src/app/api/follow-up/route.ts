import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { geminiJSON } from "@/lib/gemini";
import { matchingFacts } from "@/lib/matchmaking";

export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers });

export async function POST(request: NextRequest) {
  if (
    request.headers.get("origin") &&
    request.headers.get("origin") !== request.nextUrl.origin
  )
    return fail("Open this from BreakTheIce.", 403);
  try {
    const raw = await request.text();
    if (raw.length > 2000) return fail("Invalid request.", 400);
    const connectionId = JSON.parse(raw).connectionId;
    if (
      typeof connectionId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(connectionId)
    )
      return fail("Invalid connection.", 400);
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("Please sign in.", 401);
    const { data: connection } = await supabase
      .from("connections")
      .select("*")
      .eq("id", connectionId)
      .eq("status", "accepted")
      .maybeSingle();
    if (!connection)
      return fail("Accept this connection before creating a follow-up.", 403);
    const { data: note } = await supabase
      .from("connection_notes")
      .select("met_in_person")
      .eq("owner_id", user.id)
      .eq("connection_id", connectionId)
      .maybeSingle();
    if (!note?.met_in_person)
      return fail(
        "Save that you met in real life before drafting a follow-up.",
        400,
      );
    const peerId =
      connection.requester_id === user.id
        ? connection.recipient_id
        : connection.requester_id;
    const mine = await supabase
      .from("event_intents")
      .select("*")
      .eq("profile_id", user.id)
      .eq("ai_consent", true)
      .order("updated_at", { ascending: false })
      .limit(50);
    if (!mine.data?.length)
      return fail(
        "Opt in to AI for a shared event first. You can always write your own follow-up.",
        403,
      );
    const theirs = await supabase
      .from("event_intents")
      .select("*")
      .eq("profile_id", peerId)
      .eq("ai_consent", true)
      .in(
        "event_id",
        mine.data.map((intent) => intent.event_id),
      )
      .limit(1)
      .maybeSingle();
    const ownIntent = mine.data.find(
      (intent) => intent.event_id === theirs.data?.event_id,
    );
    if (!theirs.data || !ownIntent)
      return fail(
        "Both people need to opt in at a shared event. Write a personal message in the chat instead.",
        403,
      );
    const profiles = await supabase
      .from("profiles")
      .select("*")
      .in("id", [user.id, peerId]);
    const viewer = profiles.data?.find((profile) => profile.id === user.id);
    const peer = profiles.data?.find((profile) => profile.id === peerId);
    if (!viewer || !peer) return fail("We couldn’t load your profiles.", 503);
    if (!process.env.GEMINI_API_KEY)
      return fail(
        "Gemini isn’t connected yet. Your notes are saved and you can write a follow-up in chat.",
        503,
      );
    const { data: claimed } = await supabase.rpc("claim_match_generation", {
      p_event_id: ownIntent.event_id,
    });
    if (!claimed)
      return fail(
        "Wait 30 seconds after your last AI request, then try again.",
        429,
      );
    const viewerFacts = matchingFacts(viewer, ownIntent);
    const peerFacts = matchingFacts(peer, theirs.data);
    const schema = {
      type: "object",
      properties: {
        your_fact_id: {
          type: "string",
          enum: viewerFacts.facts.map((fact) => fact.id),
        },
        their_fact_id: {
          type: "string",
          enum: peerFacts.facts.map((fact) => fact.id),
        },
        invitation: {
          type: "string",
          enum: ["compare_notes", "explore_collaboration", "learn_more"],
        },
      },
      required: ["your_fact_id", "their_fact_id", "invitation"],
      additionalProperties: false,
    };
    const output = await geminiJSON(
      JSON.stringify({
        task: "Select the best source facts and invitation for a warm follow-up after these two people met. No private notes or chat history are provided. Do not infer what they actually discussed. Return only fact IDs and the invitation enum.",
        viewer: viewerFacts,
        recipient: peerFacts,
      }),
      schema,
    );
    if (
      !output ||
      typeof output !== "object" ||
      !("your_fact_id" in output) ||
      !("their_fact_id" in output) ||
      !("invitation" in output)
    )
      return fail("Please try drafting again.", 503);
    const yourFact = viewerFacts.facts.find(
      (fact) => fact.id === output.your_fact_id,
    );
    const theirFact = peerFacts.facts.find(
      (fact) => fact.id === output.their_fact_id,
    );
    const invitations: Record<string, string> = {
      compare_notes: "Would you be up for comparing notes sometime?",
      explore_collaboration:
        "Would you like to explore a small way to collaborate?",
      learn_more: "Would you be open to continuing the conversation?",
    };
    if (
      !yourFact ||
      !theirFact ||
      typeof output.invitation !== "string" ||
      !invitations[output.invitation]
    )
      return fail("We couldn’t verify that draft. Please try again.", 503);
    const draft = `Hi ${peer.name.split(" ")[0]}, it was lovely meeting you! Your profile mentions “${theirFact.text}”. With “${yourFact.text}” on my mind, I’d love to stay in touch. ${invitations[output.invitation]}`;
    return NextResponse.json({ draft }, { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return fail(
      message === "AI_RATE_LIMITED"
        ? "Gemini is busy or out of quota. Your notes are safe; try again later."
        : "We couldn’t create that draft. You can still write your own follow-up in chat.",
      503,
    );
  }
}
