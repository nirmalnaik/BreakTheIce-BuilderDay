"use client";

import { useEffect, useState, useTransition } from "react";
import { LockKeyhole, NotebookPen, Check } from "lucide-react";
import {
  loadConnectionNote,
  saveConnectionNote,
} from "@/app/conversation-actions";
import type { ConnectionNote } from "@/lib/types";

const demoNotes = new Map<string, ConnectionNote>();

export function ConnectionCompanion({
  connectionId,
  userId,
  demo,
  onSaved,
}: {
  connectionId: string;
  userId: string;
  demo: boolean;
  onSaved?: (note: ConnectionNote) => void;
}) {
  const [note, setNote] = useState<ConnectionNote | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [met, setMet] = useState(false);
  const [meaningful, setMeaningful] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = demo
          ? { note: demoNotes.get(connectionId) ?? null }
          : await loadConnectionNote(connectionId);
        if (!active) return;
        if (result.note) {
          setNote(result.note);
          setMet(result.note.met_in_person);
          setMeaningful(result.note.meaningful_conversation);
        }
        if ("error" in result && result.error) setError(result.error);
      } catch {
        if (active)
          setError("Your notes couldn’t load. Try again before saving.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [connectionId, demo]);
  async function save(form: FormData) {
    setError("");
    setMessage("");
    try {
      if (!demo) {
        const result = await saveConnectionNote(connectionId, form);
        if (result.error) {
          setError(result.error);
          return;
        }
      }
      const next = {
        owner_id: userId,
        connection_id: connectionId,
        notes: String(form.get("notes") || ""),
        follow_up: String(form.get("follow_up") || ""),
        met_in_person: met,
        meaningful_conversation: meaningful,
        updated_at: new Date().toISOString(),
      };
      if (demo) demoNotes.set(connectionId, next);
      setNote(next);
      onSaved?.(next);
      setMessage("Saved, just for you.");
    } catch {
      setError("We couldn’t save your notes. Please try again.");
    }
  }
  return (
    <section className="connection-companion">
      <h3>
        <NotebookPen size={17} /> Your networking companion
      </h3>
      <p className="field-hint">
        <LockKeyhole size={12} /> Private to you. The other person cannot see
        these notes. They’re never sent to Gemini.
      </p>
      {loading ? (
        <p className="field-hint">Opening your notebook…</p>
      ) : (
        <form action={(form) => startTransition(() => save(form))}>
          <label className="companion-check">
            <input
              type="checkbox"
              name="met_in_person"
              checked={met}
              onChange={(event) => {
                setMet(event.target.checked);
                if (!event.target.checked) setMeaningful(false);
              }}
            />
            <span>We met in real life</span>
          </label>
          <label className="companion-check">
            <input
              type="checkbox"
              name="meaningful_conversation"
              checked={meaningful}
              disabled={!met}
              onChange={(event) => setMeaningful(event.target.checked)}
            />
            <span>We had a meaningful conversation</span>
          </label>
          <label>
            Things worth remembering
            <textarea
              className="form-input"
              name="notes"
              aria-label="Things worth remembering"
              defaultValue={note?.notes || ""}
              placeholder="What did you learn about them? What clicked?"
              rows={3}
              maxLength={4000}
            />
          </label>
          <label>
            My next step
            <textarea
              className="form-input"
              name="follow_up"
              aria-label="My next step"
              defaultValue={note?.follow_up || ""}
              placeholder="Send that article, share an introduction, catch up next week…"
              rows={2}
              maxLength={2000}
            />
          </label>
          <button className="button button-secondary" disabled={pending}>
            {pending ? "Saving…" : "Save my private notes"}
            <Check size={15} />
          </button>
          {message && (
            <p className="field-hint" role="status">
              {message}
            </p>
          )}
        </form>
      )}
      {error && (
        <p className="form-message form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
