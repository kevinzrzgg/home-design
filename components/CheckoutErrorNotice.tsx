"use client";

import { useEffect, useState } from "react";
import { uiStringsFor } from "../lib/ui-strings";

type T = ReturnType<typeof uiStringsFor>;

/** A friendly notice for the state a checkout or billing-portal return leaves
 *  in the URL: paid (payment received), unavailable (sales not connected right
 *  now), error (a checkout could not start), portal-signin (the billing portal
 *  asked for sign-in first) or portal-unavailable. Hidden when the URL says
 *  nothing. */
export default function CheckoutErrorNotice({ t }: { t: T }) {
  const [state, setState] = useState<
    "paid" | "unavailable" | "error" | "portal-signin" | "portal-unavailable" | null
  >(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const checkout = q.get("checkout");
    if (checkout === "paid" || checkout === "unavailable" || checkout === "error") setState(checkout);
    else {
      const portal = q.get("portal");
      if (portal === "signin") setState("portal-signin");
      else if (portal === "unavailable") setState("portal-unavailable");
    }
  }, []);
  if (!state) return null;
  if (state === "portal-signin") {
    return (
      <p role="status" aria-live="polite" className="ss-lead">
        {t.portalSignin}
      </p>
    );
  }
  const text =
    state === "paid" ? t.checkoutPaid : state === "portal-unavailable" ? t.portalUnavailable : t.checkoutUnavailable;
  return (
    <p role="status" aria-live="polite" className={state === "paid" ? "ss-lead hd-notice-ok" : "ss-lead"}>
      {text}
    </p>
  );
}
