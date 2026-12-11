# BreakTheIce

A warmer way to network. Discover a gathering, get to know who's going, and arrive with three people on your hello list.

BreakTheIce uses Next.js 16.5 App Router, TypeScript, Tailwind, the existing shadcn/Base UI components, Supabase, and server-side Gemini. GitHub OAuth, event-specific intentions, AI introductions, Realtime conversations, and private companion notes are implemented without adding application dependencies.

## Run locally

Live judging URL: <https://breaktheice-aii.vercel.app>. All commits and future pushes are now at <https://github.com/nirmalnaik/BreakTheIce-BuilderDay>. The original history is preserved. Vercel's connected Git repository must point to this new repository, with production branch `main`.

For the current features, apply [the networking migration](supabase/migrations/202612100002_networking.sql) once after the original migration. It is additive and preserves existing data. Add `GEMINI_API_KEY` to Vercel Production and local `.env.local`; keep it server-only. `GEMINI_MODEL` is optional and defaults to `gemini-flash-lite-latest`, verified against the real API with synthetic profiles. If you previously set an unavailable model, remove the override or select an available model. Redeploy after changing environment variables.

GitHub provider credentials belong in Supabase, not the app. Add `https://breaktheice-aii.vercel.app/auth/callback` to Supabase's redirect allowlist and use the production origin as Site URL. The GitHub OAuth application's callback should be the Supabase provider callback shown in its dashboard, not the application callback. Users explicitly choose whether to import public work, review it before saving, and can edit their professional profile from the account menu. No private repository access is requested.

### Current judging path

**Fastest database chat demo:** run [202612100003_chat_demo.sql](supabase/migrations/202612100003_chat_demo.sql) once in Supabase SQL Editor, after migrations 001 and 002. Sign in, finish your profile, and choose **Open demo chats**. Three labelled fictional attendees appear in **My people** with **Chat now** buttons. Send a message; a clearly labelled automated reply is saved in the same private Supabase conversation. Reopen or refresh to verify persistence. The fixture accounts cannot log in, and real accounts/conversations are not modified. Each signed-in tester gets separate conversations; one tester cannot read another tester's messages. These are scripted responses for testing, not real people or AI-generated replies. The application’s public Supabase key cannot apply this migration; SQL Editor/admin access is required.

1. Continue with GitHub (or email), import public work if desired, review and save your professional profile.
2. Join a gathering. Answer the five event-specific questions. These are stored in `event_intents`, separate from `profiles`.
3. Opt in to Gemini sharing. To get three real matches, at least three **other** attendees need to join that same event, complete profiles, and opt in with their event plans. Fewer eligible people yields fewer recommendations, never fictional attendees.
4. Choose **Find my three people**. The authenticated server API sends only consenting public professional/GitHub facts and event answers. It excludes private notes, messages, and emails. Gemini ranks attendees and chooses source facts/conversation directions under a JSON schema; the server rejects unknown IDs, duplicate people, and unsupported facts. Explanations and icebreakers are composed from verified source evidence.
5. Open a recommended person, request a connection, and accept it from the other account. Accepted connections open a private Realtime chat. The chosen icebreaker becomes an editable draft; it is never sent automatically.
6. Save private notes and a follow-up action. Mark **We met in real life**, then **We had a meaningful conversation** to advance the three-conversation goal. Notes remain private even from the other participant and are never sent to Gemini. After saving that you met, choose **Draft a follow-up with Gemini**. It uses only both people's opted-in public profiles/event intentions. Review and edit the draft, then choose **Use this draft in chat**; it is never sent automatically. Private notes, follow-up actions, and message history are excluded from the model request.

`/?demo=1` supports this same presentation path with labelled fictional records, sample recommendations, simulated acceptance, and local-only chat/notes. It never calls Gemini or writes Supabase. Use real accounts and an actual event to demonstrate real Gemini inference or Realtime between browsers.

The networking migration enables Realtime for `messages` and `connections` without replacing existing publication entries. Chat also reloads on reconnection/visibility changes and periodically to recover missed updates. Only accepted participants can read or send messages through RLS. Recommendations have a per-user/per-event 30-second database cooldown and are cached privately. Refreshing a saved plan clears the displayed recommendations; generating again replaces the cache.

```powershell
npm ci
# Only if .env.local doesn't exist yet:
Copy-Item .env.example .env.local
# Fill in the two public Supabase values, then:
npm run dev
```

Open <http://localhost:3000>. The existing `.env.local` is preserved and ignored by Git. Never put a Supabase secret or `service_role` key in a `NEXT_PUBLIC_` variable. This application only needs the project URL and publishable key. Legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` is also supported as a fallback.

## Exact Supabase setup

1. Create or open your project at <https://supabase.com/dashboard>. In the project's **Connect** dialog, copy the Project URL and **publishable** key into `.env.local`:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
   ```

2. Open **SQL Editor → New query**. Paste the entire contents of [the migration](supabase/migrations/202612100001_phase_one.sql) and run it **once**. It creates the five tables, indexes, signup profile trigger, column permissions, and all RLS policies in one transaction. It also creates draft profiles for any existing Auth users. If you already manage migrations with the Supabase CLI, link this project and run `supabase db push` instead; don't also run the migration manually.

3. In **Authentication → Sign In / Providers → Email**, enable email/password signup. Keep email confirmation enabled for a normal deployment. For a disposable hackathon project, you can optionally turn off **Confirm email** to make account testing immediate; the app handles both settings.

4. In **Authentication → URL Configuration**, set **Site URL** to `http://localhost:3000`. Add `http://localhost:3000/auth/callback` and `http://localhost:3000/auth/confirm` to **Redirect URLs**. When deploying, replace the Site URL with your actual HTTPS origin and add the corresponding HTTPS callback/confirmation URLs. The Site URL determines where confirmation emails take users.

5. If confirmation is enabled, open **Authentication → Email Templates → Confirm signup** (in dashboard versions with an **Emails** section, find the **Confirm signup** template there). Set the confirmation link in its HTML body to:

   ```html
   <h2>Welcome to BreakTheIce</h2>
   <p>One good hello can change everything.</p>
   <p>
     <a
       href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email"
       >Confirm your email</a
     >
   </p>
   ```

   Save the template. The `/auth/confirm` route verifies the token hash, sets the session cookie, and sends the user to onboarding. `/auth/callback` also supports PKCE code exchange. Both use fixed destinations to prevent open redirects. Configure custom SMTP for sending to arbitrary attendees; Supabase's built-in test email sender has recipient and rate restrictions. See [Supabase SMTP guidance](https://supabase.com/docs/guides/auth/auth-smtp).

6. Add events using **Table Editor → events → Insert row** (or SQL Editor). Required values are `title`, `location`, and `starts_at`; use an ISO timestamp with an explicit offset, such as `2026-12-18T18:00:00-05:00`. `description` is recommended. `category` can be `Tech & startups`, `Design & creative`, or any community label. `cover_style` accepts `coral`, `lilac`, or `sage`; `duration_minutes` defaults to 120. IDs and creation timestamps are automatic. Event creation is admin-only in Phase 1; there is no public event-write policy.

7. Optionally run [supabase/seed.sql](supabase/seed.sql) **separately** to add three clearly labelled `[Demo]` events to your actual project. These have dates relative to when the seed first runs. It is safe to rerun, and creates no fictional user accounts. Skip this step to keep your live database free of sample events.

8. Restart the Next.js process after changing environment variables. For production, set the same two public variables in your hosting environment **before building**, and rebuild after changing them. Do not cache personalized HTML or auth responses in a shared CDN cache.

The SSR clients and Next.js `src/proxy.ts` follow [Supabase's current Next.js SSR guide](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs). Proxy verifies/refreshes the token and preserves the library's cookie and cache headers. Each server client is scoped to its request. Mutations independently authenticate the user, and RLS enforces the same boundaries if someone calls the database API directly.

## Hackathon demo (no Supabase setup needed)

Visit <http://localhost:3000/?demo=1> or choose **Try the demo**. This is an explicit, isolated preview with fictional people and events. It doesn't contact Supabase, create accounts, or write to your database. A persistent **Demo mode** banner labels it; dates are generated in the future and all changes reset on refresh.

A short presentation path:

1. Choose **Count me in** on an event.
2. Select **You're going** to open its attendees.
3. Open a person's profile and choose **Let's connect**.
4. Show the three-person hello goal and **My people** request list.
5. Show **My events**, event category/search/location filters, and the mobile layout.

The goal now counts connections you explicitly mark as a meaningful conversation in real life. Requests and accepted connections do not count until you record that conversation. In demo mode, recommendations are clearly labelled samples, acceptance is explicitly simulated, and chat/notes stay in memory until refresh.

## Privacy and database model

| Table             | Access                                                                                                                                                                                                                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profiles`        | Completed professional profiles are visible to signed-in members. Draft profiles are visible only to their owner. Only the owner can edit their profile. Emails stay in `auth.users`.                                                                                                                               |
| `events`          | Public discovery; only admins can create/change events.                                                                                                                                                                                                                                                             |
| `event_attendees` | Signed-in members can see RSVPs. Complete your profile to RSVP as yourself to an upcoming event. Only you can remove your RSVP. The primary key prevents duplicates.                                                                                                                                                |
| `connections`     | Only the two participants can read a request. Creating a pending request requires a shared event and completed profiles. Only its recipient can accept/decline it once. Participants and creation time cannot be changed through the API. An unordered unique index prevents duplicate/reverse requests.            |
| `messages`        | `conversation_id` references a connection. Only its two participants can read or insert messages, and only after acceptance. A sender must be the authenticated user. Messages cannot be edited, reassigned, or deleted through the public API. Accepted participants can chat in real time from the profile panel. |

Leaving an event does not delete an established connection. Declined requests remain declined and cannot be resubmitted in Phase 1. The attendee list in the UI is shown after joining an event; the database deliberately permits all authenticated members to read public professional profiles and RSVPs, as disclosed during onboarding.

The dashboard displays the next 50 upcoming events and loads member details in a small number of queries. Pagination and private/invite-only events are future work; this initial implementation is sized for a hackathon community.

## Checks

### GitHub OAuth troubleshooting

The GitHub button submits to `/auth/github`. That server endpoint creates the PKCE verifier and returns it in a root-path, SameSite=Lax cookie on the same HTTP 303 redirect that leaves for Supabase. Production cookies are Secure. `/auth/callback` exchanges the code exactly once and explicitly copies all session cookie writes and no-cache headers onto its final redirect. The session-refresh proxy skips these two endpoints. Browser, server, and route clients use the same cookie path and PKCE storage convention.

Production Supabase **Site URL** should be `https://breaktheice-aii.vercel.app`; its **Redirect URLs** must allow the exact `https://breaktheice-aii.vercel.app/auth/callback`. The GitHub OAuth application callback remains Supabase's `/auth/v1/callback`, as shown in the Supabase GitHub provider settings. Keep OAuth initiation and completion on the same hostname/browser. An optional `NEXT_PUBLIC_SITE_URL` must contain the intended HTTPS application origin. Forwarded hosts are accepted only when they match the known production domain or trusted Vercel environment values.

OAuth failures use `oauth_*` categories. Only `/auth/confirm` reports `confirmation`. Provider failures in URL fragments are classified in the browser, stripped from the URL, and reported using only allowlisted categories. Vercel diagnostics are prefixed `[breaktheice-auth]` and contain an event, generated reference, safe error category/status and cookie-presence/write counts. They never log request URLs, auth codes, cookies, provider descriptions, access/refresh tokens, or raw Error objects.

If the displayed error is **Supabase couldn’t save your GitHub account** (`oauth_database`), inspect Supabase Auth logs and run [supabase/diagnose-auth.sql](supabase/diagnose-auth.sql) in SQL Editor. It returns only trigger ownership/configuration and profile schema/constraints. [Migration 004](supabase/migrations/202612110004_oauth_profile_trigger.sql) makes our profile trigger idempotent, restores it if missing/disabled, and backfills missing profiles without overwriting existing ones or changing RLS. Apply it if the trigger is the cause; other custom Auth triggers or schema constraints need their corresponding database repair. The application cannot repair a failed Auth-server transaction with a public API key.

If a code exchange succeeds but that user's profile is missing, the callback attempts to create only their own draft with normal authenticated RLS, then takes them to onboarding while preserving the session.

```powershell
npm run lint
npm run typecheck
npm run build
node scripts/matchmaking.test.mjs
node scripts/oauth.test.mjs
```

The SQL security regression suite uses a temporary, in-memory PostgreSQL database through PGlite. It executes the actual migration unchanged with a minimal local simulation of Supabase's Auth roles and `auth.uid()`; it never touches the connected project. To run without adding application dependencies:

```powershell
npm install --prefix .tmp/validation --no-save --no-package-lock @electric-sql/pglite@0.3.15
node supabase/tests/rls.test.mjs
```

`.tmp` is ignored by Git. The 16 SQL checks cover the signup trigger, draft privacy, profile ownership, RSVP ownership/duplicates, request direction/acceptance, message authorization and spoofing, immutable messages, idempotent sample seed, event-intent consent, atomic AI cooldown, private companion notes and private recommendations. The matchmaking tests additionally verify structured API requests, grounded evidence, distinct real attendee IDs, unsupported-fact rejection, quota errors and incomplete responses. A real Gemini request using synthetic profiles was also validated successfully.

For live integration testing, use two accounts in separate browser sessions, join the same event, exchange/accept a request, and send messages in both directions. Add a third unrelated account to verify it cannot read the other accounts' messages or notes. A complete local headless demo test covers onboarding, three sample recommendations, an icebreaker into chat, simulated acceptance, messages, private-note persistence, meaningful progress, responsive layouts, the GitHub CTA, and the authenticated API boundary. It does not substitute for authorizing GitHub with a real account or checking cross-browser Supabase Realtime in production.

No migration has been applied to your hosted Supabase project by this implementation. SQL Editor or CLI access is required for that manual step; the public keys in `.env.local` cannot run DDL.
