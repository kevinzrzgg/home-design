"use client";

import { useEffect, useState } from "react";

/** A friendly notice when the pricing page is opened with ?checkout=error
 *  (the checkout route redirects here when a checkout cannot start). */
export default function CheckoutErrorNotice() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("checkout") === "error") setShown(true);
  }, []);
  if (!shown) return null;
  return (
    <p role="status" className="ss-lead">
      Checkout is temporarily unavailable. The free tool keeps working, and you can try again later.
    </p>
  );
}
