"use client";

import { useAccount } from "../AccountArea";

/** The pricing page's manage entry: a subscriber opens their billing portal
 *  (cancel, invoices) straight from here; a signed-out visitor is sent through
 *  sign-in first by /api/pay/portal and lands back on this page. The control is
 *  always on the page, so the way to cancel is never hidden behind a state. */
export default function ManageSubscriptionLink() {
  const account = useAccount();
  const label =
    account.status === "signed-in" && account.plan !== "free"
      ? "Manage or cancel your subscription"
      : "Manage or cancel a subscription";
  return (
    <a href="/api/pay/portal" data-shipsite-billing-portal="true" className="ss-secondary">
      {label}
    </a>
  );
}
