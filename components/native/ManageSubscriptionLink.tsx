"use client";

import { useAccount } from "../AccountArea";

/** The signed-in subscriber's manage entry under the plan cards; signed-out visitors see nothing extra. */
export default function ManageSubscriptionLink() {
  const account = useAccount();
  if (account.status !== "signed-in" || account.plan === "free") return null;
  return (
    <a href="/api/pay/portal" data-shipsite-billing-portal="true" className="ss-secondary">
      Manage or cancel your subscription
    </a>
  );
}
