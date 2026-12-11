"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  Coffee,
  Compass,
  Heart,
  LogOut,
  MapPin,
  MessageCircle,
  Search,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { Brand, Avatar } from "./brand";
import { EventArt, HelloArt } from "./event-art";
import { EventNetworking } from "./event-networking";
import { Conversation } from "./conversation";
import { ConnectionCompanion } from "./connection-companion";
import { createClient } from "@/lib/supabase/client";
import { prepareChatDemo } from "@/app/conversation-actions";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog";
import {
  requestConnection,
  respondToConnection,
  setAttendance,
  signOut,
} from "@/app/actions";
import type {
  ActionResult,
  Connection,
  DashboardData,
  Event,
  Profile,
  ConnectionNote,
} from "@/lib/types";

function eventDate(date: string, format: "full" | "month" | "day" | "time") {
  const options: Intl.DateTimeFormatOptions =
    format === "full"
      ? { weekday: "short", month: "short", day: "numeric" }
      : format === "month"
        ? { month: "short" }
        : format === "day"
          ? { day: "numeric" }
          : { hour: "numeric", minute: "2-digit" };
  return new Intl.DateTimeFormat("en-CA", {
    ...options,
    timeZone: "America/Toronto",
  }).format(new Date(date));
}

export function Dashboard({
  data,
  demo,
}: {
  data: DashboardData;
  demo: boolean;
}) {
  const [tab, setTab] = useState("discover");
  const [category, setCategory] = useState("All gatherings");
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [selectedPerson, setSelectedPerson] = useState<Profile | null>(null);
  const [initialDraft, setInitialDraft] = useState("");
  const [localNotes, setLocalNotes] = useState<ConnectionNote[]>([]);
  const [chatDemoReady, setChatDemoReady] = useState(false);
  const router = useRouter();
  const [demoAttendance, setDemoAttendance] = useState(data.attendance);
  const [demoConnections, setDemoConnections] = useState(data.connections);
  const [notice, setNotice] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const attendance = demo ? demoAttendance : data.attendance;
  const connections = demo ? demoConnections : data.connections;
  const joined = (id: string) =>
    attendance.some((a) => a.event_id === id && a.profile_id === data.userId);
  const attendees = (id: string) =>
    data.people.filter((p) =>
      attendance.some((a) => a.event_id === id && a.profile_id === p.id),
    );
  const relationship = (id: string) =>
    connections.find((c) => c.requester_id === id || c.recipient_id === id);
  const myEvents = data.events.filter((event) => joined(event.id));
  const progress = Math.min(
    (demo ? localNotes : (data.notes ?? [])).filter(
      (note) => note.meaningful_conversation,
    ).length,
    3,
  );
  useEffect(() => {
    if (demo || !data.userId) return;
    const supabase = createClient();
    const refresh = () => router.refresh();
    const channel = supabase
      .channel(`my-connections:${data.userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "connections" },
        refresh,
      )
      .subscribe((state) => {
        if (state === "SUBSCRIBED") refresh();
      });
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 20000);
    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [data.userId, demo, router]);

  function openPerson(person: Profile, draft = "") {
    setInitialDraft(draft);
    setSelectedPerson(person);
  }
  function openChatDemo() {
    startTransition(async () => {
      try {
        const result = await prepareChatDemo();
        setNotice(result);
        if (!result.error) {
          setTab("people");
          setChatDemoReady(true);
          router.refresh();
        }
      } catch {
        setNotice({
          error: "We couldn’t open the database demo. Please try again.",
        });
      }
    });
  }
  const categories = [
    "All gatherings",
    ...new Set(data.events.map((event) => event.category)),
  ];
  const filtered = data.events.filter(
    (event) =>
      (tab !== "events" || joined(event.id)) &&
      (category === "All gatherings" || event.category === category) &&
      `${event.title} ${event.description} ${event.location}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      event.location.toLowerCase().includes(location.toLowerCase()),
  );

  function run(action: () => Promise<ActionResult>, onSuccess?: () => void) {
    startTransition(async () => {
      try {
        const result = await action();
        setNotice(result);
        if (!result.error) onSuccess?.();
      } catch {
        setNotice({
          error: "Something interrupted that request. Please try again.",
        });
      }
    });
  }

  function rsvp(event: Event, attend: boolean) {
    if (demo) {
      setDemoAttendance((current) =>
        attend
          ? [
              ...current,
              {
                event_id: event.id,
                profile_id: "demo-you",
                created_at: new Date().toISOString(),
              },
            ]
          : current.filter(
              (a) => !(a.event_id === event.id && a.profile_id === "demo-you"),
            ),
      );
      setNotice({
        success: attend
          ? "Demo RSVP added. Meet a few of the sample attendees!"
          : "Demo RSVP removed.",
      });
      if (attend) setSelectedEvent(event);
    } else
      run(
        () => setAttendance(event.id, attend),
        () => {
          if (attend) setSelectedEvent(event);
        },
      );
  }

  function connect(person: Profile) {
    if (demo) {
      setDemoConnections((current) => [
        ...current,
        {
          id: `demo-${person.id}`,
          requester_id: "demo-you",
          recipient_id: person.id,
          status: "pending",
          created_at: new Date().toISOString(),
        },
      ]);
      setNotice({
        success: "Demo request sent. This stays in this preview only.",
      });
    } else run(() => requestConnection(person.id));
  }

  function answer(connection: Connection, status: "accepted" | "declined") {
    if (demo)
      setDemoConnections((current) =>
        current.map((c) => (c.id === connection.id ? { ...c, status } : c)),
      );
    else run(() => respondToConnection(connection.id, status));
  }

  function renderJoinButton(event: Event, compact = false) {
    if (!data.userId)
      return (
        <Link
          href="/login"
          className={compact ? "text-action" : "button button-primary"}
        >
          Sign in to join <ArrowUpRight size={16} />
        </Link>
      );
    if (!data.profile?.onboarded)
      return (
        <Link href="/onboarding" className="button button-primary">
          Finish your profile <ArrowRight size={16} />
        </Link>
      );
    if (joined(event.id))
      return (
        <button
          className={
            compact ? "text-action text-green" : "button button-secondary"
          }
          onClick={() => setSelectedEvent(event)}
        >
          <Check size={16} /> You’re going{!compact && " · Meet attendees"}
        </button>
      );
    return (
      <button
        className={compact ? "text-action" : "button button-primary"}
        disabled={pending}
        onClick={() => rsvp(event, true)}
      >
        {pending ? "Saving…" : "Count me in"} <ArrowUpRight size={16} />
      </button>
    );
  }

  function renderConnectionButton(person: Profile) {
    const connection = relationship(person.id);
    if (connection)
      return (
        <div className="profile-connection-state">
          <span
            className={`connection-label ${connection.status === "accepted" ? "text-green" : ""}`}
          >
            <Check size={15} />
            {connection.status === "accepted"
              ? "Connected"
              : connection.status === "pending"
                ? "Request pending"
                : "Request declined"}
          </span>
          {connection.status === "pending" &&
            connection.recipient_id === data.userId && (
              <div className="connection-actions">
                <button
                  className="button button-primary"
                  disabled={pending}
                  onClick={() => answer(connection, "accepted")}
                >
                  Accept & say hello <Check size={15} />
                </button>
                <button
                  className="quiet-button"
                  disabled={pending}
                  onClick={() => answer(connection, "declined")}
                >
                  Decline
                </button>
              </div>
            )}
          {demo && connection.status === "pending" && (
            <button
              className="quiet-button"
              onClick={() => answer(connection, "accepted")}
            >
              Demo: simulate an accepted request
            </button>
          )}
          {connection.status === "pending" &&
            connection.requester_id === data.userId &&
            !demo && (
              <p className="field-hint">
                Once they accept, your private conversation opens here.
              </p>
            )}
        </div>
      );
    return (
      <button
        className="button button-primary"
        disabled={pending}
        onClick={() => connect(person)}
      >
        {pending ? "Sending…" : "Let’s connect"}
        <ArrowUpRight size={16} />
      </button>
    );
  }

  return (
    <>
      {demo && (
        <div className="demo-banner">
          <span>
            <Sparkles size={14} />
            <strong>Demo mode</strong>
            <span className="demo-detail">
              {" "}
              · Fictional people & events. Changes reset on refresh.
            </span>
          </span>
          <Link href="/">
            Exit preview <X size={13} />
          </Link>
        </div>
      )}
      <header className="site-header">
        <div className="header-inner">
          <Brand demo={demo} />
          <nav aria-label="Main navigation" className="main-nav">
            {[
              ["discover", "Discover"],
              ["events", "My events"],
              ["people", "My people"],
            ].map(([id, label]) => (
              <button
                key={id}
                aria-current={tab === id ? "page" : undefined}
                onClick={() => {
                  setTab(id);
                  setCategory("All gatherings");
                  setSearch("");
                  setLocation("");
                }}
              >
                {label}
                {id === "events" && myEvents.length > 0 && (
                  <span className="nav-count">{myEvents.length}</span>
                )}
              </button>
            ))}
          </nav>
          <div className="header-account">
            {data.userId ? (
              <>
                <Link
                  href={demo ? "/?demo=1" : "/onboarding?edit=1"}
                  className="account-link"
                  aria-label={demo ? "Demo profile" : "Edit your profile"}
                  onClick={
                    demo
                      ? (e) => {
                          e.preventDefault();
                          setSelectedPerson(data.profile);
                        }
                      : undefined
                  }
                >
                  <Avatar name={data.profile?.name || "You"} small />
                  <span>
                    {data.profile?.name.split(" ")[0] || "Your profile"}
                  </span>
                  <ChevronDown size={14} />
                </Link>
                {!demo && (
                  <form action={signOut}>
                    <button className="icon-button" aria-label="Sign out">
                      <LogOut size={17} />
                    </button>
                  </form>
                )}
              </>
            ) : (
              <>
                <Link href="/?demo=1" className="preview-link">
                  Try the demo
                </Link>
                <Link href="/login" className="button button-dark">
                  Come on in <ArrowRight size={16} />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="main-shell">
        {data.error && (
          <div className="setup-notice" role="alert">
            <span>{data.error}</span>
            <Link href="/?demo=1">
              Explore demo <ArrowRight size={15} />
            </Link>
          </div>
        )}
        {data.userId && !data.profile?.onboarded && (
          <div className="setup-notice">
            <span>Let people get to know the person behind the name.</span>
            <Link href="/onboarding">
              Complete your profile <ArrowRight size={15} />
            </Link>
          </div>
        )}
        {!demo && (
          <section className="chat-demo-callout">
            <span className="goal-icon">
              <MessageCircle size={22} />
            </span>
            <div>
              <strong>Try a real, database-backed conversation.</strong>
              <p>
                Three fictional attendees. Ready-to-open chats. Clearly labelled
                automated replies. Your messages persist in Supabase.
              </p>
            </div>
            {!data.userId ? (
              <Link className="button button-primary" href="/login">
                Sign in to test chat <ArrowRight size={16} />
              </Link>
            ) : !data.profile?.onboarded ? (
              <Link className="button button-primary" href="/onboarding">
                Finish profile to chat <ArrowRight size={16} />
              </Link>
            ) : (
              <button
                className="button button-primary"
                disabled={pending}
                onClick={openChatDemo}
              >
                {pending ? "Opening your chats…" : "Open demo chats"}
                <MessageCircle size={16} />
              </button>
            )}
          </section>
        )}
        {chatDemoReady && (
          <div className="database-demo-banner" role="status">
            <strong>Database demo chats are ready.</strong>
            <span>
              Open a person labelled [Demo] below. Messages and scripted replies
              are saved to your private Supabase conversation.
            </span>
          </div>
        )}
        {tab === "discover" && (
          <>
            <section className="hero">
              <div className="hero-copy">
                <div className="eyebrow">
                  <span className="tiny-star">✳</span> GOOD PEOPLE. REAL
                  CONNECTIONS.
                </div>
                <h1>
                  Your people are
                  <br />
                  out there.<span className="serif-text"> Say hello.</span>
                </h1>
                <p>
                  Skip the awkward entrance. Find your next gathering,
                  <br className="desktop-break" /> meet a few friendly faces,
                  and arrive feeling like you belong.
                </p>
                <a href="#gatherings" className="hero-link">
                  Find your next hello <ArrowDown size={16} />
                </a>
              </div>
              <HelloArt />
            </section>
            <section
              className="goal-strip"
              aria-label="Your networking intention"
            >
              <div className="goal-intro">
                <span className="goal-icon">
                  <Heart size={20} />
                </span>
                <div>
                  <strong>A little intention goes a long way.</strong>
                  <p>One event. Three people. A world of possibility.</p>
                </div>
              </div>
              <div className="goal-progress">
                <div className="goal-circles">
                  {[1, 2, 3].map((n) => (
                    <span key={n} className={n <= progress ? "goal-done" : ""}>
                      {n <= progress ? <Check size={15} /> : n}
                    </span>
                  ))}
                </div>
                <div>
                  <strong>{progress} of 3 conversations</strong>
                  <span>meaningful, in real life</span>
                </div>
              </div>
              <button
                className="goal-action"
                onClick={() => {
                  setTab("people");
                  setCategory("All gatherings");
                }}
              >
                Your connections <ArrowRight size={17} />
              </button>
            </section>
          </>
        )}
        {tab !== "people" ? (
          <section id="gatherings" className="gatherings-section">
            <div className="section-heading">
              <div>
                <div className="eyebrow">
                  {tab === "events"
                    ? "MAKE YOURSELF AT HOME"
                    : "GO FROM SCROLLING TO SHOWING UP"}
                </div>
                <h2>
                  {tab === "events"
                    ? "Your next good plans."
                    : "Find a room you’ll love."}
                </h2>
                <p>
                  {tab === "events"
                    ? "You’re on the list. Get to know a few faces before you go."
                    : "Gatherings for the curious, the ambitious, and the just-getting-started."}
                </p>
              </div>
              <button
                className={`filter-button ${showFilters ? "filter-active" : ""}`}
                aria-expanded={showFilters}
                onClick={() => setShowFilters(!showFilters)}
              >
                <SlidersHorizontal size={16} /> Filters
                {location && <span className="filter-dot" />}
              </button>
            </div>
            <div className="discovery-controls">
              <div className="category-tabs" aria-label="Event categories">
                {categories.map((c) => (
                  <button
                    key={c}
                    aria-pressed={category === c}
                    className={category === c ? "category-active" : ""}
                    onClick={() => setCategory(c)}
                  >
                    {c === "All gatherings" && <Compass size={15} />} {c}
                  </button>
                ))}
              </div>
              <label className="search-field">
                <Search size={17} />
                <span className="sr-only">Search events</span>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Find your kind of gathering"
                />
              </label>
            </div>
            {showFilters && (
              <div className="filter-panel">
                <label>
                  Location
                  <input
                    className="form-input"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="City, venue, or online"
                  />
                </label>
                <p>Showing upcoming events. All times are in Toronto time.</p>
                <button
                  className="text-action"
                  onClick={() => {
                    setLocation("");
                    setSearch("");
                    setCategory("All gatherings");
                  }}
                >
                  Clear filters <X size={14} />
                </button>
              </div>
            )}
            <div className="event-grid">
              {filtered.map((event) => {
                const guests = attendees(event.id);
                return (
                  <article className="event-card" key={event.id}>
                    <button
                      className="event-art-button"
                      onClick={() => setSelectedEvent(event)}
                      aria-label={`View ${event.title}`}
                    >
                      <EventArt style={event.cover_style} />
                      <span className="date-badge">
                        <span>{eventDate(event.starts_at, "month")}</span>
                        <strong>{eventDate(event.starts_at, "day")}</strong>
                      </span>
                      {joined(event.id) && (
                        <span className="going-badge">
                          <Check size={12} /> You’re going
                        </span>
                      )}
                    </button>
                    <div className="event-card-body">
                      <span
                        className={`category-label label-${event.cover_style}`}
                      >
                        {event.category}
                      </span>
                      <button
                        className="event-title"
                        onClick={() => setSelectedEvent(event)}
                      >
                        <h3>{event.title}</h3>
                        <ArrowUpRight size={20} />
                      </button>
                      <div className="event-meta">
                        <span>
                          <CalendarDays size={14} />
                          {eventDate(event.starts_at, "full")}
                          <span className="meta-dot">·</span>
                          {eventDate(event.starts_at, "time")}
                        </span>
                        <span>
                          <MapPin size={14} />
                          {event.location}
                        </span>
                      </div>
                      <div className="event-footer">
                        <button
                          className="attendee-preview"
                          onClick={() => setSelectedEvent(event)}
                          aria-label={`View attendees for ${event.title}`}
                        >
                          {guests.length ? (
                            <>
                              <span className="avatar-stack">
                                {guests.slice(0, 3).map((p, i) => (
                                  <Avatar
                                    name={p.name}
                                    index={i + 1}
                                    small
                                    key={p.id}
                                  />
                                ))}
                              </span>
                              <span>{guests.length} going</span>
                            </>
                          ) : (
                            <span>
                              {data.userId
                                ? "Be the first to join"
                                : "Meet your people"}
                            </span>
                          )}
                        </button>
                        {renderJoinButton(event, true)}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            {filtered.length === 0 && (
              <div className="empty-state">
                <span className="empty-icon">
                  <Coffee size={30} />
                </span>
                <h3>
                  {tab === "events"
                    ? "Your next good plan starts here."
                    : search || location || category !== "All gatherings"
                      ? "A different search, a new possibility."
                      : "A little quiet before the hellos."}
                </h3>
                <p>
                  {tab === "events"
                    ? "Join a gathering and it’ll appear here. Then get to know who’s going."
                    : search || location || category !== "All gatherings"
                      ? "Try another interest, city, or a broader search."
                      : "Your community’s upcoming events will appear here. Explore the demo to see how it feels."}
                </p>
                <button
                  className="button button-secondary"
                  onClick={() => {
                    setTab("discover");
                    setSearch("");
                    setLocation("");
                    setCategory("All gatherings");
                  }}
                >
                  {tab === "events" ? "Explore gatherings" : "Reset filters"}
                  <ArrowRight size={16} />
                </button>
                {!data.events.length && (
                  <Link className="text-action" href="/?demo=1">
                    Take a demo tour <ArrowUpRight size={16} />
                  </Link>
                )}
              </div>
            )}
            <p className="events-footnote">
              <span>✳</span> Come for the event. Leave with your people.
            </p>
          </section>
        ) : (
          <section className="people-section">
            <div className="section-heading">
              <div className="eyebrow">A FAMILIAR FACE CHANGES EVERYTHING</div>
              <h1>
                Your hello list<span className="coral-text">.</span>
              </h1>
              <p>
                People you’ve reached out to, and people who’d love to meet you.
              </p>
            </div>
            <div className="people-list">
              {connections.map((connection) => {
                const person = data.people.find(
                  (p) =>
                    p.id ===
                    (connection.requester_id === data.userId
                      ? connection.recipient_id
                      : connection.requester_id),
                );
                if (!person) return null;
                const incoming =
                  connection.recipient_id === data.userId &&
                  connection.status === "pending";
                return (
                  <article className="connection-card" key={connection.id}>
                    <button
                      className="person-summary"
                      onClick={() => openPerson(person)}
                    >
                      <Avatar
                        name={person.name}
                        index={data.people.indexOf(person)}
                      />
                      <span>
                        <strong>{person.name}</strong>
                        <span>{person.headline}</span>
                        <small>
                          {incoming
                            ? "Would love to connect with you"
                            : connection.status === "accepted"
                              ? "Connected · Open your conversation & private notes"
                              : connection.status === "declined"
                                ? "Request declined"
                                : "You sent a connection request"}
                        </small>
                      </span>
                    </button>
                    {incoming ? (
                      <div className="connection-actions">
                        <button
                          className="button button-secondary"
                          disabled={pending}
                          onClick={() => answer(connection, "declined")}
                        >
                          Decline
                        </button>
                        <button
                          className="button button-primary"
                          disabled={pending}
                          onClick={() => answer(connection, "accepted")}
                        >
                          Accept <Check size={15} />
                        </button>
                      </div>
                    ) : connection.status === "accepted" ? (
                      <button
                        className="button button-primary"
                        onClick={() => openPerson(person)}
                      >
                        <MessageCircle size={16} />
                        Chat now
                      </button>
                    ) : (
                      <span className="connection-label">
                        <Clock3 size={16} />{" "}
                        {connection.status}
                      </span>
                    )}
                  </article>
                );
              })}
            </div>
            {!connections.length && (
              <div className="empty-state">
                <span className="empty-icon">
                  <Users size={30} />
                </span>
                <h3>Every connection starts with a hello.</h3>
                <p>
                  Join an event, explore who’s going, and reach out to three
                  people you’d like to meet.
                </p>
                <button
                  className="button button-primary"
                  onClick={() => setTab("discover")}
                >
                  Find a gathering <ArrowRight size={16} />
                </button>
              </div>
            )}
            <div className="gentle-note">
              <Heart size={20} />
              <p>
                No perfect introduction needed. A little curiosity is a great
                place to start.
                <br />
                <span>
                  Accept a connection to chat before the event. Keep private
                  notes and follow-up actions, then mark your meaningful
                  conversations in real life.
                </span>
              </p>
            </div>
          </section>
        )}
        <section className="bottom-note">
          <span className="note-star">✳</span>
          <div>
            <h3>You don’t have to work the room.</h3>
            <p>Just find a few people who make it feel a little smaller.</p>
          </div>
          <span className="note-script">you’ve got this ↗</span>
        </section>
        <footer className="site-footer">
          <Brand demo={demo} />
          <span>A warmer way to network.</span>
          <span>
            Made for meaningful hellos <Heart size={13} />
          </span>
        </footer>
      </main>
      <Dialog
        open={!!selectedEvent && !selectedPerson}
        onOpenChange={(open) => {
          if (!open) setSelectedEvent(null);
        }}
      >
        <DialogContent className="detail-dialog">
          {selectedEvent && (
            <>
              <div className="detail-art">
                <EventArt style={selectedEvent.cover_style} large />
              </div>
              <div className="detail-body">
                <span
                  className={`category-label label-${selectedEvent.cover_style}`}
                >
                  {selectedEvent.category}
                </span>
                <DialogTitle className="detail-title">
                  {selectedEvent.title}
                </DialogTitle>
                <DialogDescription className="detail-description">
                  {selectedEvent.description}
                </DialogDescription>
                <div className="detail-meta">
                  <span>
                    <CalendarDays size={17} />
                    {eventDate(selectedEvent.starts_at, "full")} ·{" "}
                    {eventDate(selectedEvent.starts_at, "time")} (Toronto)
                  </span>
                  <span>
                    <MapPin size={17} />
                    {selectedEvent.location}
                  </span>
                  <span>
                    <Clock3 size={17} />
                    {selectedEvent.duration_minutes} minutes · Come as you are
                  </span>
                </div>
                <div className="detail-rsvp">
                  {renderJoinButton(selectedEvent)}
                  {selectedEvent.is_demo && !demo && data.userId && (
                    <button
                      className="button button-primary"
                      disabled={pending}
                      onClick={() => {
                        setSelectedEvent(null);
                        openChatDemo();
                      }}
                    >
                      Open demo chats <MessageCircle size={16} />
                    </button>
                  )}
                  {joined(selectedEvent.id) && (
                    <button
                      className="quiet-button"
                      disabled={pending}
                      onClick={() => rsvp(selectedEvent, false)}
                    >
                      Can’t make it? Leave event
                    </button>
                  )}
                </div>
                {joined(selectedEvent.id) &&
                  data.userId &&
                  !selectedEvent.is_demo && (
                    <EventNetworking
                      key={selectedEvent.id}
                      event={selectedEvent}
                      userId={data.userId}
                      demo={demo}
                      people={attendees(selectedEvent.id).filter(
                        (person) => person.id !== data.userId,
                      )}
                      onPerson={openPerson}
                    />
                  )}
                <div className="attendees-heading">
                  <h3>A few friendly faces</h3>
                  <span>
                    {data.userId
                      ? `${attendees(selectedEvent.id).length} going`
                      : "Say hello before you go"}
                  </span>
                </div>
                {joined(selectedEvent.id) ? (
                  <>
                    <p className="attendees-intro">
                      Pick three people you’d love to meet. Your future self
                      will thank you.
                    </p>
                    <div className="attendee-list">
                      {attendees(selectedEvent.id)
                        .filter((p) => p.id !== data.userId)
                        .map((p, i) => (
                          <button
                            className="attendee-row"
                            key={p.id}
                            onClick={() => openPerson(p)}
                          >
                            <Avatar name={p.name} index={i + 1} />
                            <span>
                              <strong>{p.name}</strong>
                              <span>{p.headline}</span>
                            </span>
                            {relationship(p.id)?.status === "accepted" ? (
                              <span className="attendee-chat-label">
                                <MessageCircle size={14} />
                                Chat now
                              </span>
                            ) : (
                              <ArrowUpRight size={17} />
                            )}
                          </button>
                        ))}
                      {attendees(selectedEvent.id).filter(
                        (p) => p.id !== data.userId,
                      ).length === 0 && (
                        <p className="attendees-intro">
                          You’re the first one here. Check back as more people
                          join.
                        </p>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="attendees-locked">
                    <Users size={23} />
                    <p>
                      {data.userId
                        ? "Join this gathering to get to know who’s coming."
                        : "Sign in and join this gathering to meet the attendees."}
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!selectedPerson}
        onOpenChange={(open) => {
          if (!open) setSelectedPerson(null);
        }}
      >
        <DialogContent className="profile-dialog">
          {selectedPerson && (
            <>
              <div className="profile-top">
                <span className="eyebrow">A PERSON WORTH SAYING HELLO TO</span>
                <Avatar
                  name={selectedPerson.name}
                  index={data.people.indexOf(selectedPerson)}
                />
                <DialogTitle className="detail-title">
                  {selectedPerson.name}
                </DialogTitle>
                <DialogDescription>{selectedPerson.headline}</DialogDescription>
              </div>
              {selectedPerson.is_demo && (
                <div className="database-demo-banner">
                  <strong>Fictional demo attendee</strong>
                  <span>
                    This chat is saved in Supabase. Replies are automated demo
                    text, not a real person.
                  </span>
                </div>
              )}
              <p className="profile-bio">
                {selectedPerson.bio ||
                  "Sometimes a good conversation is the best introduction."}
              </p>
              <div className="profile-section">
                <h3>Curious about</h3>
                <div className="interest-tags">
                  {selectedPerson.interests.map((i) => (
                    <span key={i}>{i}</span>
                  ))}
                </div>
              </div>
              <div className="profile-section">
                <h3>Here to</h3>
                <div className="profile-goals">
                  {selectedPerson.networking_goals.map((g) => (
                    <span key={g}>
                      <Sparkles size={14} />
                      {g}
                    </span>
                  ))}
                </div>
              </div>
              {selectedPerson.github_data &&
                Array.isArray(selectedPerson.github_data.repositories) && (
                  <div className="profile-section">
                    <h3>Public GitHub work</h3>
                    <a
                      className="text-action"
                      href={`https://github.com/${encodeURIComponent(selectedPerson.github_data.username)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View GitHub profile ↗
                    </a>
                    <div className="interest-tags">
                      {selectedPerson.github_data.languages?.map((language) => (
                        <span key={language}>{language}</span>
                      ))}
                    </div>
                    {selectedPerson.github_data.repositories.map((repo) => (
                      <div className="repo-review" key={repo.name}>
                        <span>
                          <strong>{repo.name}</strong>
                          <small>
                            {repo.description}
                            {repo.language && ` · ${repo.language}`}
                          </small>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              {selectedPerson.id !== data.userId &&
                renderConnectionButton(selectedPerson)}
              {data.userId &&
                relationship(selectedPerson.id)?.status === "accepted" && (
                  <Conversation
                    key={`chat-${relationship(selectedPerson.id)!.id}-${initialDraft}`}
                    connectionId={relationship(selectedPerson.id)!.id}
                    userId={data.userId}
                    name={selectedPerson.name}
                    demo={demo}
                    initialDraft={initialDraft}
                    simulatedPeer={!!selectedPerson.is_demo}
                  />
                )}
              {data.userId && relationship(selectedPerson.id) && (
                <ConnectionCompanion
                  key={`notes-${relationship(selectedPerson.id)!.id}`}
                  connectionId={relationship(selectedPerson.id)!.id}
                  userId={data.userId}
                  demo={demo}
                  onDraft={(draft) => setInitialDraft(draft)}
                  onSaved={(note) => {
                    if (demo)
                      setLocalNotes((current) => [
                        ...current.filter(
                          (item) => item.connection_id !== note.connection_id,
                        ),
                        note,
                      ]);
                    else router.refresh();
                  }}
                />
              )}
              <button
                className="quiet-button"
                onClick={() => setSelectedPerson(null)}
              >
                {selectedEvent
                  ? "Back to the gathering"
                  : "Back to your people"}
              </button>
            </>
          )}
        </DialogContent>
      </Dialog>
      {notice && (
        <div
          className={`toast ${notice.error ? "toast-error" : ""}`}
          role={notice.error ? "alert" : "status"}
        >
          {notice.error ? <X size={18} /> : <Check size={18} />}
          <span>{notice.error || notice.success}</span>
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setNotice(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </>
  );
}
