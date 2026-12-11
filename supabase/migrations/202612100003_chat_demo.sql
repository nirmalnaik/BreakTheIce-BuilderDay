-- Database-backed chat demo. Run ONCE after migrations 001 and 002.
-- Creates only clearly labelled fictional, non-login accounts. Existing real
-- profiles, events, requests, and conversations are not changed.
begin;
alter table public.profiles add column if not exists is_demo boolean not null default false;
alter table public.events add column if not exists is_demo boolean not null default false;

-- No email, password, or identity is created, and these fixture users are banned
-- from authentication. Direct INSERT does not send signup emails.
insert into auth.users(id, raw_user_meta_data, banned_until) values
('b71d0000-0000-4000-8000-000000000001','{"is_demo":true,"name":"Demo Maya Chen"}'::jsonb,'infinity'),
('b71d0000-0000-4000-8000-000000000002','{"is_demo":true,"name":"Demo Jordan Williams"}'::jsonb,'infinity'),
('b71d0000-0000-4000-8000-000000000003','{"is_demo":true,"name":"Demo Priya Shah"}'::jsonb,'infinity')
on conflict(id) do nothing;

update public.profiles set name='[Demo] Maya Chen', headline='Fictional founder · Community products', bio='FICTIONAL DEMO ATTENDEE. I build community products and enjoy discussing early-stage ideas. Messages to this account receive clearly labelled automated demo replies.', interests=array['Supabase','Community','Startups'], networking_goals=array['Find collaborators'], onboarded=true, is_demo=true
where id='b71d0000-0000-4000-8000-000000000001';
update public.profiles set name='[Demo] Jordan Williams', headline='Fictional creative developer · TypeScript & design', bio='FICTIONAL DEMO ATTENDEE. I enjoy accessible interfaces, creative development, and building small useful tools. This is a sample account for testing chat.', interests=array['TypeScript','Design','Accessibility'], networking_goals=array['Meet my community'], onboarded=true, is_demo=true
where id='b71d0000-0000-4000-8000-000000000002';
update public.profiles set name='[Demo] Priya Shah', headline='Fictional product lead · Thoughtful software', bio='FICTIONAL DEMO ATTENDEE. I explore how good product decisions help communities connect. This account exists only for the hackathon demonstration.', interests=array['Product','AI','Mentorship'], networking_goals=array['Share what I know'], onboarded=true, is_demo=true
where id='b71d0000-0000-4000-8000-000000000003';

insert into public.events(id,title,description,location,starts_at,category,cover_style,duration_minutes,is_demo)
values('b71d0000-0000-4000-8000-000000000010','[Demo] BreakTheIce Chat Lab','A database-backed chat demo with three fictional attendees. Open a conversation, send a message, and receive a labelled automated demo reply. Your messages persist in Supabase. This is not a real networking event.','Online · Hackathon demo',now()+interval '30 days','Chat demo','coral',90,true)
on conflict(id) do nothing;

insert into public.event_attendees(event_id,profile_id)
select 'b71d0000-0000-4000-8000-000000000010'::uuid,id from public.profiles where id in (
'b71d0000-0000-4000-8000-000000000001','b71d0000-0000-4000-8000-000000000002','b71d0000-0000-4000-8000-000000000003')
on conflict do nothing;

insert into public.event_intents(event_id,profile_id,looking_for,working_on,people_to_meet,topics,success_looks_like,ai_consent)
values
('b71d0000-0000-4000-8000-000000000010','b71d0000-0000-4000-8000-000000000001','Demo: collaborators for a community product','Demo: a Supabase community app','Demo: designers and developers','Supabase, community, startups','Demo: three thoughtful introductions',true),
('b71d0000-0000-4000-8000-000000000010','b71d0000-0000-4000-8000-000000000002','Demo: creative collaborators','Demo: accessible TypeScript interfaces','Demo: designers, engineers, and founders','TypeScript, design, accessibility','Demo: swap practical product ideas',true),
('b71d0000-0000-4000-8000-000000000010','b71d0000-0000-4000-8000-000000000003','Demo: new perspectives on community products','Demo: thoughtful AI-assisted product experiences','Demo: product builders and community organizers','Product, AI, mentorship','Demo: help someone clarify their next step',true)
on conflict do nothing;

create function public.prepare_chat_demo() returns uuid
language plpgsql security definer set search_path='' as $$
declare
  viewer uuid := auth.uid();
  demo_event uuid := 'b71d0000-0000-4000-8000-000000000010';
  person record;
  conversation uuid;
begin
  if viewer is null then raise exception 'Sign in to start the database demo'; end if;
  if not exists(select 1 from public.profiles where id=viewer and onboarded and not is_demo) then
    raise exception 'Complete your professional profile first';
  end if;
  if not exists(select 1 from public.events where id=demo_event and is_demo) then
    raise exception 'The demo event is not configured';
  end if;
  insert into public.event_attendees(event_id,profile_id) values(demo_event,viewer) on conflict do nothing;
  for person in select id,name from public.profiles where is_demo and id in (
    'b71d0000-0000-4000-8000-000000000001','b71d0000-0000-4000-8000-000000000002','b71d0000-0000-4000-8000-000000000003'
  ) loop
    insert into public.connections(requester_id,recipient_id,status) values(viewer,person.id,'accepted') on conflict do nothing;
    select id into conversation from public.connections where (requester_id=viewer and recipient_id=person.id) or (requester_id=person.id and recipient_id=viewer);
    update public.connections set status='accepted' where id=conversation;
    if not exists(select 1 from public.messages where conversation_id=conversation) then
      insert into public.messages(conversation_id,sender_id,content)
      values(conversation,person.id,'[Automated demo message] Hi! I’m '||person.name||', a fictional attendee. Send me a message to test this database-backed conversation. Replies are scripted demo responses, not a real person.');
    end if;
  end loop;
  return demo_event;
end;
$$;
revoke all on function public.prepare_chat_demo() from public, anon;
grant execute on function public.prepare_chat_demo() to authenticated;

create function public.reply_in_demo_conversation() returns trigger
language plpgsql security definer set search_path='' as $$
declare person public.profiles; reply text;
begin
  -- Never impersonate a real attendee, act on a stranger's conversation, or
  -- recursively reply to a demo reply. The caller can send only as themselves.
  if auth.uid() is null or new.sender_id <> auth.uid() then return new; end if;
  select p.* into person from public.connections c join public.profiles p
    on p.id=case when c.requester_id=new.sender_id then c.recipient_id else c.requester_id end
    where c.id=new.conversation_id and c.status='accepted'
      and new.sender_id in (c.requester_id,c.recipient_id) and p.is_demo and p.id in (
      'b71d0000-0000-4000-8000-000000000001','b71d0000-0000-4000-8000-000000000002','b71d0000-0000-4000-8000-000000000003');
  if person.id is null then return new; end if;
  if not exists(select 1 from public.event_attendees a where a.event_id='b71d0000-0000-4000-8000-000000000010' and a.profile_id=new.sender_id) then return new; end if;
  if lower(new.content) ~ '(meet|coffee|hello|hi|hey)' then
    reply := 'Hello! For this demo, imagine we are meeting at the event welcome desk. What are you working on, and what would make this event useful for you?';
  elsif lower(new.content) ~ '(work|build|project|app|supabase|code)' then
    reply := 'That sounds like a good conversation starter. My sample interests are '||array_to_string(person.interests,', ')||'. What part of your project would you most like feedback on?';
  else
    reply := 'Thanks for sharing! A useful next step is to compare what we are each hoping to learn. Which topic would you like to explore when we meet at the event?';
  end if;
  insert into public.messages(conversation_id,sender_id,content,created_at)
  values(new.conversation_id,person.id,'[Automated demo reply] '||reply,new.created_at+interval '1 millisecond');
  return new;
end;
$$;
revoke all on function public.reply_in_demo_conversation() from public, anon, authenticated;
create trigger demo_conversation_reply after insert on public.messages for each row execute function public.reply_in_demo_conversation();
commit;
