"use client";

import { useEffect } from "react";
import { track } from "../lib/shipsite-events";

/** The checkout page's own view record: one checkout_page_view per page load,
 *  carrying the returning order id when the payment provider sent one back.
 *  The effect runs once per mount, and track() dedupes repeats on top of that. */
export default function CheckoutViewTracker() {
  useEffect(() => {
    const order = new URLSearchParams(window.location.search).get("order") ?? "";
    track("checkout_page_view", { order });
  }, []);
  return null;
}
