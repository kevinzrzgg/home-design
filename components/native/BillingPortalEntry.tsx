"use client";

import { useEffect, useState } from "react";

type Entry =
  | { state: "checking" }
  | { state: "portal" }
  | { state: "sign-in-ready" }
  | { state: "sign-in-required" }
  | { state: "unavailable" };

// The pricing page's manage/cancel entry. Signed in: the billing-portal link.
// Signed out: a hint that links to sign-in once sign-in is connected — until
// then, plain text, because the free-first launch opens no sign-in route.
export default function BillingPortalEntry() {
  const [entry, setEntry] = useState<Entry>({ state: "checking" });

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [me, cfg] = await Promise.all([
          fetch("/api/auth/me", { headers: { accept: "application/json" } }),
          fetch("/api/auth/config", { headers: { accept: "application/json" } }),
        ]);
        if (!me.ok || !cfg.ok) throw new Error("plan api unavailable");
        const meBody = (await me.json()) as { user?: unknown };
        const cfgBody = (await cfg.json()) as { sign_in_ready?: boolean };
        if (!live) return;
        if (meBody?.user) setEntry({ state: "portal" });
        else if (cfgBody?.sign_in_ready) setEntry({ state: "sign-in-ready" });
        else setEntry({ state: "sign-in-required" });
      } catch {
        if (live) setEntry({ state: "unavailable" });
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  if (entry.state === "checking") return null;
  if (entry.state === "portal") {
    return (
      <p className="ss-billing-entry">
        <a href="/api/pay/portal" data-shipsite-billing-portal="true">Manage or cancel subscription</a>
      </p>
    );
  }
  if (entry.state === "sign-in-ready") {
    return (
      <p className="ss-billing-entry">
        Managing or cancelling a subscription needs a signed-in account.{" "}
        <a href={`/api/auth/google/start?returnTo=${encodeURIComponent("/pricing/")}`}>Sign in to manage your subscription</a>.
      </p>
    );
  }
  return (
    <p className="ss-billing-entry">
      Managing or cancelling a subscription needs a signed-in account. Sign-in is not open yet — while it is closed,
      every restyle on this site is free and needs no account.
    </p>
  );
}
