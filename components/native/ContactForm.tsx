"use client";

import { useState, type FormEvent } from "react";
import { Field, PrimaryAction } from "../Layout";

/** The site's contact form: posts to the Worker, which stores the message in D1. */
export function ContactForm() {
  const [status, setStatus] = useState("");
  const [sending, setSending] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending) return;
    const form = e.currentTarget;
    setSending(true);
    setStatus("");
    try {
      const res = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: typeof window === "undefined" ? "" : window.location.pathname,
          name: (new FormData(form).get("name") as string | null) ?? "",
          email: (new FormData(form).get("email") as string | null) ?? "",
          message: (new FormData(form).get("message") as string | null) ?? "",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { stored?: boolean; error?: string };
      if (res.ok && data.stored !== false) {
        setStatus("Thank you — your message was received and we will reply by email.");
        form.reset();
      } else {
        setStatus(data.error === "rate_limited"
          ? "You have sent several messages already. Please try again a little later."
          : "Your message could not be stored just now. Please try again.");
      }
    } catch {
      setStatus("Your message could not be sent. Please try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <form data-shipsite-contact onSubmit={submit} className="ss-stack">
      <Field label="Your name (optional)" htmlFor="cfName">
        <input id="cfName" name="name" type="text" autoComplete="name" />
      </Field>
      <Field label="Your email, for the reply" htmlFor="cfEmail">
        <input id="cfEmail" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Your message" htmlFor="cfMessage">
        <textarea id="cfMessage" name="message" required minLength={1} rows={6} />
      </Field>
      <PrimaryAction type="submit" aria-disabled={sending}>{sending ? "Sending…" : "Send message"}</PrimaryAction>
      <p data-shipsite-status role="status" aria-live="polite">{status}</p>
    </form>
  );
}
