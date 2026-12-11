"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Message } from "@/lib/types";

const demoMessages = new Map<string, Message[]>();
function mergeMessages(current: Message[], next: Message[]) {
  return [
    ...new Map(
      [...current, ...next].map((message) => [message.id, message]),
    ).values(),
  ].sort(
    (a, b) =>
      a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
  );
}

export function Conversation({
  connectionId,
  userId,
  name,
  demo,
  initialDraft = "",
  simulatedPeer = false,
}: {
  connectionId: string;
  userId: string;
  name: string;
  demo: boolean;
  initialDraft?: string;
  simulatedPeer?: boolean;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState(initialDraft);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Connecting…");
  const [loading, setLoading] = useState(true);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [messages.length]);
  useEffect(() => {
    if (demo) {
      let active = true;
      void Promise.resolve().then(() => {
        if (!active) return;
        setMessages(demoMessages.get(connectionId) ?? []);
        setStatus("Local demo · no messages are sent");
        setLoading(false);
      });
      return () => {
        active = false;
      };
    }
    const supabase = createClient();
    let active = true;
    let live = false;
    async function refresh() {
      try {
        const { data, error } = await supabase
          .from("messages")
          .select("*")
          .eq("conversation_id", connectionId)
          .order("created_at", { ascending: false })
          .limit(100);
        if (!active) return;
        if (error) setError("Messages couldn’t load. Please try again.");
        else {
          setMessages((current) => mergeMessages(current, data ?? []));
          setError("");
        }
      } catch {
        if (active) setError("Your connection was interrupted. Reconnecting…");
      } finally {
        if (active) setLoading(false);
      }
    }
    const channel = supabase
      .channel(`conversation:${connectionId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${connectionId}`,
        },
        (payload) => {
          if (active)
            setMessages((current) =>
              mergeMessages(current, [payload.new as Message]),
            );
        },
      )
      .subscribe((state) => {
        if (!active) return;
        live = state === "SUBSCRIBED";
        setStatus(
          live
            ? "Live conversation"
            : "Reconnecting · messages refresh automatically",
        );
        if (live) void refresh();
      });
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 10000);
    const onFocus = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
      void supabase.removeChannel(channel);
    };
  }, [connectionId, demo]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || content.length > 4000 || sending) return;
    setSending(true);
    setError("");
    try {
      if (demo) {
        const message = {
          id: crypto.randomUUID(),
          conversation_id: connectionId,
          sender_id: userId,
          content,
          created_at: new Date().toISOString(),
        };
        setMessages((current) => {
          const next = mergeMessages(current, [message]);
          demoMessages.set(connectionId, next);
          return next;
        });
      } else {
        const { data, error } = await createClient()
          .from("messages")
          .insert({ conversation_id: connectionId, sender_id: userId, content })
          .select("*")
          .single();
        if (error || !data) {
          setError(
            "Your message wasn’t sent. Check your connection and make sure this request is accepted, then retry.",
          );
          return;
        }
        setMessages((current) => mergeMessages(current, [data]));
      }
      setDraft("");
    } catch {
      setError(
        "Your message wasn’t sent. Your draft is still here; please retry.",
      );
    } finally {
      setSending(false);
    }
  }
  return (
    <section className="conversation">
      <div className="conversation-heading">
        <h3>
          {simulatedPeer
            ? "Database demo conversation"
            : "A hello before the event"}
        </h3>
        <span>
          <i className={status === "Live conversation" ? "live-dot" : ""} />
          {status}
        </span>
      </div>
      <div
        className="message-list"
        role="log"
        aria-label={`Conversation with ${name}`}
        aria-live="polite"
      >
        {loading && <p className="field-hint">Loading your conversation…</p>}
        {!loading && !messages.length && (
          <p className="chat-empty">
            No perfect opener needed. Say hello, share what caught your eye, or
            suggest meeting at the event.
          </p>
        )}
        {messages.map((message) => (
          <div
            className={`chat-message ${message.sender_id === userId ? "message-own" : ""}`}
            key={message.id}
          >
            <span>
              {message.sender_id === userId ? "You" : name.split(" ")[0]}
            </span>
            <p>{message.content}</p>
            <time dateTime={message.created_at}>
              {new Date(message.created_at).toLocaleTimeString("en-CA", {
                hour: "numeric",
                minute: "2-digit",
              })}
            </time>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <form className="message-composer" onSubmit={send}>
        <label className="sr-only" htmlFor={`message-${connectionId}`}>
          Message {name}
        </label>
        <textarea
          id={`message-${connectionId}`}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={`Say hello to ${name.split(" ")[0]}…`}
          maxLength={4000}
          rows={2}
          required
        />
        <button
          className="button button-primary"
          disabled={sending || !draft.trim()}
          aria-label="Send message"
        >
          <Send size={16} />
          {sending ? "Sending…" : "Send"}
        </button>
      </form>
      {error && (
        <p className="form-message form-error" role="alert">
          {error}
        </p>
      )}
      <p className="chat-privacy">
        {simulatedPeer
          ? "This is a private, persistent demo chat. Replies are scripted and explicitly labelled. No real person receives these messages."
          : "Visible only to the two of you. AI matching never reads your messages."}
      </p>
    </section>
  );
}
