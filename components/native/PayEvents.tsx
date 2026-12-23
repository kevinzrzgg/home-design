"use client";

import { useEffect } from "react";
import { track } from "../../lib/shipsite-events";

/** Reports the paid funnel's pricing-page steps: price_view when the page's
 *  prices render, and first_paid_use the first time this session the account
 *  reads back as holding a paid plan. */
export default function PayEvents() {
  useEffect(() => {
    track("price_view", { where: "pricing" });
    let alive = true;
    fetch("/api/pay/plan")
      .then((r) => (r.ok ? r.json() : null))
      .then((plan: { tier?: string } | null) => {
        if (!alive || !plan?.tier || plan.tier === "free") return;
        if (sessionStorage.getItem("hd_first_paid_use")) return;
        sessionStorage.setItem("hd_first_paid_use", "1");
        track("first_paid_use", { plan: plan.tier });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return null;
}
