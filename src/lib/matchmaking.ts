import type { EventIntent, MatchRecommendation, Profile } from "./types";

export type MatchingPerson = {
  id: string;
  facts: { id: string; text: string }[];
};
export function matchingFacts(
  profile: Profile,
  intent: EventIntent,
): MatchingPerson {
  const source: [string, unknown][] = [
    ["headline", profile.headline],
    ["bio", profile.bio],
    ["interests", profile.interests.join(", ")],
    ["goals", profile.networking_goals.join(", ")],
    ["looking_for", intent.looking_for],
    ["working_on", intent.working_on],
    ["people_to_meet", intent.people_to_meet],
    ["topics", intent.topics],
    ["success", intent.success_looks_like],
  ];
  const github = profile.github_data;
  if (github && Array.isArray(github.languages))
    source.push([
      "github_languages",
      github.languages
        .filter((value) => typeof value === "string")
        .slice(0, 12)
        .join(", "),
    ]);
  if (github && Array.isArray(github.repositories))
    github.repositories.slice(0, 8).forEach((repo, index) => {
      if (repo && typeof repo.name === "string")
        source.push([
          `repository_${index}`,
          `${repo.name}: ${typeof repo.description === "string" ? repo.description : ""}${typeof repo.language === "string" ? ` (${repo.language})` : ""}`,
        ]);
    });
  return {
    id: profile.id,
    facts: source
      .filter(([, value]) => typeof value === "string" && value.trim())
      .map(([id, text]) => ({ id, text: String(text).trim().slice(0, 240) })),
  };
}

export function matchSchema(
  viewer: MatchingPerson,
  candidates: MatchingPerson[],
) {
  const count = Math.min(3, candidates.length);
  const candidateFactIds = [
    ...new Set(
      candidates.flatMap((person) => person.facts.map((fact) => fact.id)),
    ),
  ];
  return {
    type: "object",
    properties: {
      matches: {
        type: "array",
        minItems: count,
        maxItems: count,
        items: {
          type: "object",
          properties: {
            attendee_id: {
              type: "string",
              enum: candidates.map((person) => person.id),
            },
            your_fact_id: {
              type: "string",
              enum: viewer.facts.map((fact) => fact.id),
            },
            their_fact_id: { type: "string", enum: candidateFactIds },
            angle: {
              type: "string",
              enum: [
                "shared_interest",
                "complementary_work",
                "shared_goal",
                "learn_something",
              ],
            },
            opener: {
              type: "string",
              enum: ["compare_notes", "collaborate", "learn"],
            },
            topic_fact_ids: {
              type: "array",
              minItems: 1,
              maxItems: 3,
              items: { type: "string", enum: candidateFactIds },
            },
          },
          required: [
            "attendee_id",
            "your_fact_id",
            "their_fact_id",
            "angle",
            "opener",
            "topic_fact_ids",
          ],
          additionalProperties: false,
        },
      },
    },
    required: ["matches"],
    additionalProperties: false,
  };
}

// Gemini selects and ranks evidence. All displayed attendee facts are copied
// from our input, never free-form model assertions about a real person.
export function validateMatches(
  raw: unknown,
  viewer: MatchingPerson,
  candidates: MatchingPerson[],
): MatchRecommendation[] {
  if (
    !raw ||
    typeof raw !== "object" ||
    !("matches" in raw) ||
    !Array.isArray(raw.matches) ||
    raw.matches.length !== Math.min(3, candidates.length)
  )
    throw new Error("Invalid recommendation count");
  const used = new Set<string>();
  return raw.matches.map((match: Record<string, unknown>) => {
    const person = candidates.find((person) => person.id === match.attendee_id);
    if (!person || used.has(person.id))
      throw new Error("Unknown or repeated attendee");
    used.add(person.id);
    const yours = viewer.facts.find((fact) => fact.id === match.your_fact_id);
    const theirs = person.facts.find((fact) => fact.id === match.their_fact_id);
    if (
      !yours ||
      !theirs ||
      !Array.isArray(match.topic_fact_ids) ||
      !match.topic_fact_ids.length ||
      match.topic_fact_ids.length > 3
    )
      throw new Error("Missing source evidence");
    const topics = match.topic_fact_ids.map((id) => {
      const fact = person.facts.find((fact) => fact.id === id);
      if (!fact) throw new Error("Unsupported discussion topic");
      return fact.text;
    });
    const angles: Record<string, string> = {
      shared_interest: "A possible shared interest",
      complementary_work: "Potential to help each other build",
      shared_goal: "A goal worth exploring together",
      learn_something: "A chance to learn from a new perspective",
    };
    const questions: Record<string, string> = {
      compare_notes: "What would you most like to compare notes on?",
      collaborate:
        "Is there a small way we could help each other move forward?",
      learn: "What’s one thing you’ve learned that you’d love to share?",
    };
    if (
      typeof match.angle !== "string" ||
      !angles[match.angle] ||
      typeof match.opener !== "string" ||
      !questions[match.opener]
    )
      throw new Error("Invalid recommendation angle");
    return {
      attendee_id: person.id,
      reason: `${angles[match.angle]}. You shared “${yours.text}”; they shared “${theirs.text}”.`,
      icebreaker: `You mentioned “${theirs.text}”. I’m here with “${yours.text}” in mind. ${questions[match.opener]}`,
      topics: [...new Set(topics)],
      your_fact: yours.text,
      their_fact: theirs.text,
    };
  });
}
