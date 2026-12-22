"use client";

import { useEffect, useState } from "react";
import { uiStringsFor } from "../lib/ui-strings";

type T = ReturnType<typeof uiStringsFor>;

/** A friendly notice for the state a checkout return leaves in the URL:
 *  paid (payment received), unavailable (sales not connected right now) or
 *  error (a checkout could not start). Hidden when the URL says nothing. */
export default function CheckoutErrorNotice({ t }: { t: T }) {
  const [state, setState] = useState<"paid" | "unavailable" | "error" | null>(null);
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("checkout");
    if (v === "paid" || v === "unavailable" || v === "error") setState(v);
  }, []);
  if (!state) return null;
  const text = state === "paid" ? t.checkoutPaid : t.checkoutUnavailable;
  return (
    <p role="status" aria-live="polite" className={state === "paid" ? "ss-lead hd-notice-ok" : "ss-lead"}>
      {text}
    </p>
  );
}
