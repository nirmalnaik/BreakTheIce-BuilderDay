// Real PostgreSQL policy tests using an ephemeral PGlite database.
// See README for the isolated test-tool install; nothing contacts live Supabase.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { PGlite } = await import(
  pathToFileURL(
    resolve(
      process.argv[2] ||
        ".tmp/validation/node_modules/@electric-sql/pglite/dist/index.js",
    ),
  ).href
);
const db = new PGlite();
let passed = 0;
const A = "10000000-0000-4000-8000-000000000001";
const B = "10000000-0000-4000-8000-000000000002";
const C = "10000000-0000-4000-8000-000000000003";
const D = "10000000-0000-4000-8000-000000000004";
const E = "20000000-0000-4000-8000-000000000001";
const OLD = "20000000-0000-4000-8000-000000000002";

async function check(name, fn) {
  await fn();
  passed++;
  console.log(`PASS ${name}`);
}

async function as(user, fn) {
  await db.exec(`set role ${user ? "authenticated" : "anon"}`);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
    user || "",
  ]);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

async function denied(sql, values = []) {
  await assert.rejects(
    db.query(sql, values),
    /permission denied|row-level security|duplicate key|check constraint/i,
  );
}

try {
  // Model Supabase's auth schema and roles; execute the application migration
  // unchanged so actual PostgreSQL grants, constraints and RLS are tested.
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb, banned_until timestamptz);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated;
  `);
  await db.exec(
    await readFile(
      new URL("../migrations/202612100001_phase_one.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL("../migrations/202612100002_networking.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.query("insert into auth.users(id) values ($1), ($2), ($3), ($4)", [
    A,
    B,
    C,
    D,
  ]);
  await check("signup trigger creates a private draft profile", async () => {
    const result = await db.query("select * from public.profiles where id=$1", [
      A,
    ]);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].onboarded, false);
    await as(B, async () =>
      assert.equal(
        (await db.query("select * from public.profiles where id=$1", [A])).rows
          .length,
        0,
      ),
    );
  });
  await db.query(
    "update public.profiles set name='Test member', headline='Builder', interests=array['Design'], networking_goals=array['Find collaborators'], onboarded=true where id <> $1",
    [D],
  );
  await db.query(
    "insert into public.events(id,title,location,starts_at) values ($1,'Future event','Toronto',now()+interval '7 days'),($2,'Past event','Toronto',now()-interval '1 day')",
    [E, OLD],
  );
  await check(
    "anonymous users discover events but cannot read profiles or messages",
    async () => {
      await as(null, async () => {
        assert.equal(
          (await db.query("select * from public.events")).rows.length,
          2,
        );
        await denied("select * from public.profiles");
        await denied("select * from public.messages");
        await denied("select * from public.event_attendees");
      });
    },
  );
  await check("members can edit only their own profile", async () => {
    await as(A, async () => {
      await db.query("update public.profiles set bio='Hello' where id=$1", [A]);
      assert.equal(
        (
          await db.query(
            "update public.profiles set bio='Spoofed' where id=$1 returning id",
            [B],
          )
        ).rows.length,
        0,
      );
      await denied("update public.profiles set id=$1 where id=$2", [B, A]);
      await denied("update public.profiles set created_at=now() where id=$1", [
        A,
      ]);
    });
  });
  await check(
    "RSVP requires a complete profile, self identity and upcoming event",
    async () => {
      await as(D, () =>
        denied(
          "insert into public.event_attendees(event_id,profile_id) values ($1,$2)",
          [E, D],
        ),
      );
      await as(A, async () => {
        await denied(
          "insert into public.event_attendees(event_id,profile_id) values ($1,$2)",
          [E, B],
        );
        await denied(
          "insert into public.event_attendees(event_id,profile_id) values ($1,$2)",
          [OLD, A],
        );
        await db.query(
          "insert into public.event_attendees(event_id,profile_id) values ($1,$2)",
          [E, A],
        );
        await denied(
          "insert into public.event_attendees(event_id,profile_id) values ($1,$2)",
          [E, A],
        );
      });
      await as(B, () =>
        db.query(
          "insert into public.event_attendees(event_id,profile_id) values ($1,$2)",
          [E, B],
        ),
      );
    },
  );
  await check("members cannot remove someone else’s RSVP", async () => {
    await as(A, async () =>
      assert.equal(
        (
          await db.query(
            "delete from public.event_attendees where profile_id=$1 returning *",
            [B],
          )
        ).rows.length,
        0,
      ),
    );
  });
  let conversation;
  await check(
    "connection requests require a shared event and start pending",
    async () => {
      await as(A, async () => {
        await denied(
          "insert into public.connections(requester_id,recipient_id) values($1,$2)",
          [A, C],
        );
        await denied(
          "insert into public.connections(requester_id,recipient_id) values($1,$2)",
          [B, A],
        );
        await denied(
          "insert into public.connections(requester_id,recipient_id,status) values($1,$2,'accepted')",
          [A, B],
        );
        await denied(
          "insert into public.connections(requester_id,recipient_id) values($1,$1)",
          [A],
        );
        conversation = (
          await db.query(
            "insert into public.connections(requester_id,recipient_id) values($1,$2) returning id,status",
            [A, B],
          )
        ).rows[0];
        assert.equal(conversation.status, "pending");
      });
      await as(B, () =>
        denied(
          "insert into public.connections(requester_id,recipient_id) values($1,$2)",
          [B, A],
        ),
      );
    },
  );
  await check(
    "pending conversations cannot send or expose messages",
    async () => {
      await as(A, () =>
        denied(
          "insert into public.messages(conversation_id,sender_id,content) values($1,$2,'Hello')",
          [conversation.id, A],
        ),
      );
    },
  );
  await check(
    "only the recipient can accept; participants cannot be replaced",
    async () => {
      await as(A, async () =>
        assert.equal(
          (
            await db.query(
              "update public.connections set status='accepted' where id=$1 returning id",
              [conversation.id],
            )
          ).rows.length,
          0,
        ),
      );
      await as(B, async () => {
        await denied(
          "update public.connections set requester_id=$1 where id=$2",
          [C, conversation.id],
        );
        await denied(
          "update public.connections set recipient_id=$1 where id=$2",
          [C, conversation.id],
        );
        assert.equal(
          (
            await db.query(
              "update public.connections set status='accepted' where id=$1 returning id",
              [conversation.id],
            )
          ).rows.length,
          1,
        );
        assert.equal(
          (
            await db.query(
              "update public.connections set status='pending' where id=$1 returning id",
              [conversation.id],
            )
          ).rows.length,
          0,
        );
      });
    },
  );
  let message;
  await check(
    "accepted participants can send as themselves and read their conversation",
    async () => {
      await as(A, async () => {
        message = (
          await db.query(
            "insert into public.messages(conversation_id,sender_id,content) values($1,$2,'Hello there') returning *",
            [conversation.id, A],
          )
        ).rows[0];
        await denied(
          "insert into public.messages(conversation_id,sender_id,content) values($1,$2,'Spoofed')",
          [conversation.id, B],
        );
        await denied(
          "insert into public.messages(conversation_id,sender_id,content) values($1,$2,'  ')",
          [conversation.id, A],
        );
        await denied(
          "insert into public.messages(conversation_id,sender_id,content,created_at) values($1,$2,'Spoofed time',now())",
          [conversation.id, A],
        );
      });
      await as(B, async () =>
        assert.equal(
          (
            await db.query("select content from public.messages where id=$1", [
              message.id,
            ])
          ).rows[0].content,
          "Hello there",
        ),
      );
    },
  );
  await check(
    "outsiders cannot read requests or read/send private messages",
    async () => {
      await as(C, async () => {
        assert.equal(
          (
            await db.query("select * from public.connections where id=$1", [
              conversation.id,
            ])
          ).rows.length,
          0,
        );
        assert.equal(
          (
            await db.query(
              "select * from public.messages where conversation_id=$1",
              [conversation.id],
            )
          ).rows.length,
          0,
        );
        await denied(
          "insert into public.messages(conversation_id,sender_id,content) values($1,$2,'Intrusion')",
          [conversation.id, C],
        );
      });
    },
  );
  await check(
    "messages cannot be edited, reassigned or deleted through the API",
    async () => {
      await as(A, async () => {
        await denied(
          "update public.messages set content='Changed' where id=$1",
          [message.id],
        );
        await denied("update public.messages set sender_id=$1 where id=$2", [
          B,
          message.id,
        ]);
        await denied("delete from public.messages where id=$1", [message.id]);
      });
    },
  );
  await check(
    "optional event seed is idempotent and explicitly labelled",
    async () => {
      const seed = await readFile(
        new URL("../seed.sql", import.meta.url),
        "utf8",
      );
      await db.exec(seed);
      await db.exec(seed);
      assert.equal(
        (
          await db.query(
            "select id from public.events where title like '[Demo]%'",
          )
        ).rows.length,
        3,
      );
    },
  );
  await check(
    "event intentions stay separate and require shared attendance plus consent",
    async () => {
      await as(A, async () => {
        await db.query(
          "insert into public.event_intents(event_id,profile_id,looking_for,working_on,people_to_meet,topics,success_looks_like,ai_consent) values($1,$2,'Collaborators','A product','Builders','Supabase','Three good conversations',false)",
          [E, A],
        );
        await denied(
          "insert into public.event_intents(event_id,profile_id,looking_for,working_on,people_to_meet,topics,success_looks_like) values($1,$2,'x','x','x','x','x')",
          [E, B],
        );
        assert.equal(
          (
            await db.query(
              "select public.claim_match_generation($1) as allowed",
              [E],
            )
          ).rows[0].allowed,
          false,
        );
      });
      await as(B, async () =>
        assert.equal(
          (
            await db.query(
              "select * from public.event_intents where profile_id=$1",
              [A],
            )
          ).rows.length,
          0,
        ),
      );
      await as(A, () =>
        db.query(
          "update public.event_intents set ai_consent=true where event_id=$1 and profile_id=$2",
          [E, A],
        ),
      );
      await as(B, async () =>
        assert.equal(
          (
            await db.query(
              "select * from public.event_intents where profile_id=$1",
              [A],
            )
          ).rows.length,
          1,
        ),
      );
      await as(C, async () =>
        assert.equal(
          (
            await db.query(
              "select * from public.event_intents where profile_id=$1",
              [A],
            )
          ).rows.length,
          0,
        ),
      );
    },
  );
  await check(
    "AI generation cooldown is atomic and requires consent",
    async () => {
      await as(A, async () => {
        assert.equal(
          (
            await db.query(
              "select public.claim_match_generation($1) as allowed",
              [E],
            )
          ).rows[0].allowed,
          true,
        );
        assert.equal(
          (
            await db.query(
              "select public.claim_match_generation($1) as allowed",
              [E],
            )
          ).rows[0].allowed,
          false,
        );
      });
      await as(C, async () =>
        assert.equal(
          (
            await db.query(
              "select public.claim_match_generation($1) as allowed",
              [E],
            )
          ).rows[0].allowed,
          false,
        ),
      );
    },
  );
  await check(
    "companion notes are private even from the other participant",
    async () => {
      await as(A, () =>
        db.query(
          "insert into public.connection_notes(owner_id,connection_id,notes,met_in_person,meaningful_conversation,follow_up) values($1,$2,'Private reflection',true,true,'Send a useful link')",
          [A, conversation.id],
        ),
      );
      await as(B, async () => {
        assert.equal(
          (
            await db.query(
              "select * from public.connection_notes where connection_id=$1",
              [conversation.id],
            )
          ).rows.length,
          0,
        );
        await denied(
          "insert into public.connection_notes(owner_id,connection_id,notes) values($1,$2,'Not mine')",
          [A, conversation.id],
        );
      });
      await as(C, () =>
        denied(
          "insert into public.connection_notes(owner_id,connection_id,notes) values($1,$2,'Intrusion')",
          [C, conversation.id],
        ),
      );
      await as(A, () =>
        denied(
          "update public.connection_notes set met_in_person=false where owner_id=$1",
          [A],
        ),
      );
    },
  );
  await check(
    "saved recommendations are visible only to their owner",
    async () => {
      await as(A, () =>
        db.query(
          "insert into public.event_matches(event_id,profile_id,matches) values($1,$2,'[]'::jsonb)",
          [E, A],
        ),
      );
      await as(B, async () =>
        assert.equal(
          (
            await db.query(
              "select * from public.event_matches where event_id=$1",
              [E],
            )
          ).rows.length,
          0,
        ),
      );
      await as(C, () =>
        denied(
          "insert into public.event_matches(event_id,profile_id,matches) values($1,$2,'[]'::jsonb)",
          [E, A],
        ),
      );
    },
  );
  await db.exec(
    await readFile(
      new URL("../migrations/202612100003_chat_demo.sql", import.meta.url),
      "utf8",
    ),
  );
  let demoConversation;
  const demoPerson = "b71d0000-0000-4000-8000-000000000001";
  await check(
    "database demo fixtures are labelled and cannot log in",
    async () => {
      assert.equal(
        (
          await db.query(
            "select count(*)::int as count from public.profiles where is_demo and name like '[Demo]%'",
          )
        ).rows[0].count,
        3,
      );
      assert.equal(
        (
          await db.query(
            "select count(*)::int as count from auth.users where banned_until='infinity'",
          )
        ).rows[0].count,
        3,
      );
      await as(A, () =>
        denied("update public.profiles set is_demo=true where id=$1", [A]),
      );
    },
  );
  await check(
    "demo setup requires authentication and an onboarded profile",
    async () => {
      await as(null, () => denied("select public.prepare_chat_demo()"));
      await as(D, () =>
        assert.rejects(
          db.query("select public.prepare_chat_demo()"),
          /Complete your professional profile/,
        ),
      );
    },
  );
  await check(
    "demo setup creates three accepted chats and is idempotent",
    async () => {
      await as(A, async () => {
        await db.query("select public.prepare_chat_demo()");
        await db.query("select public.prepare_chat_demo()");
        const chats = await db.query(
          "select c.id,c.recipient_id from public.connections c join public.profiles p on p.id=c.recipient_id where c.requester_id=$1 and p.is_demo and c.status='accepted'",
          [A],
        );
        assert.equal(chats.rows.length, 3);
        demoConversation = chats.rows.find(
          (chat) => chat.recipient_id === demoPerson,
        ).id;
        assert.equal(
          (
            await db.query(
              "select * from public.messages where conversation_id=$1",
              [demoConversation],
            )
          ).rows.length,
          1,
        );
      });
    },
  );
  await check(
    "database demo messages persist and produce exactly one labelled reply",
    async () => {
      await as(A, async () => {
        await db.query(
          "insert into public.messages(conversation_id,sender_id,content) values($1,$2,'Hello! I am building a Supabase app.')",
          [demoConversation, A],
        );
        const messages = await db.query(
          "select sender_id,content from public.messages where conversation_id=$1 order by created_at",
          [demoConversation],
        );
        assert.equal(messages.rows.length, 3);
        assert.equal(messages.rows[1].sender_id, A);
        assert.equal(messages.rows[2].sender_id, demoPerson);
        assert.ok(
          messages.rows[2].content.startsWith("[Automated demo reply]"),
        );
        await denied(
          "insert into public.messages(conversation_id,sender_id,content) values($1,$2,'Spoofed')",
          [demoConversation, demoPerson],
        );
      });
    },
  );
  await check(
    "another demo participant cannot read your demo chat",
    async () => {
      await as(B, async () => {
        await db.query("select public.prepare_chat_demo()");
        assert.equal(
          (
            await db.query(
              "select * from public.messages where conversation_id=$1",
              [demoConversation],
            )
          ).rows.length,
          0,
        );
      });
    },
  );
  await check(
    "demo reply trigger does not act in real people's conversations",
    async () => {
      await as(A, async () => {
        const before = (
          await db.query(
            "select * from public.messages where conversation_id=$1",
            [conversation.id],
          )
        ).rows.length;
        await db.query(
          "insert into public.messages(conversation_id,sender_id,content) values($1,$2,'Hello!')",
          [conversation.id, A],
        );
        assert.equal(
          (
            await db.query(
              "select * from public.messages where conversation_id=$1",
              [conversation.id],
            )
          ).rows.length,
          before + 1,
        );
      });
    },
  );
  await db.exec(await readFile(new URL("../migrations/202612110004_oauth_profile_trigger.sql",import.meta.url),"utf8"));
  await check("OAuth signup profile trigger tolerates an already-created profile",async()=>{
    await db.exec(`create function public.test_precreate_profile() returns trigger language plpgsql security definer set search_path='' as $$ begin insert into public.profiles(id,name) values(new.id,'Existing profile'); return new; end; $$;
    create trigger a_precreate_profile after insert on auth.users for each row execute function public.test_precreate_profile();`);
    const id="40000000-0000-4000-8000-000000000001";
    await db.query("insert into auth.users(id) values($1)",[id]);
    const profiles=await db.query("select name from public.profiles where id=$1",[id]);
    assert.equal(profiles.rows.length,1);assert.equal(profiles.rows[0].name,"Existing profile");
  });
  console.log(`\n${passed} PostgreSQL security checks passed.`);
} finally {
  await db.close();
}
