"use client";

import { useState } from "react";

export type PlanLaunchButtonProps = {
  /** The button's words from the approved copy ("Get Pro — launches soon"). */
  label: string;
  /** The plan's tier id (data-product). */
  product: string;
  /** The funnel offer id (data-shipsite-offer). */
  offer: string;
  /** The card's filled (featured) button look. */
  primary?: boolean;
  /** The inline notice revealed on click, while checkout is closed. */
  notice: string;
  /** The waitlist link's words and target inside that notice. */
  noticeLinkLabel: string;
  noticeHref: string;
};

/** A paid plan's pricing-page button while checkout is closed. It keeps the
 *  buy click measurable (data-shipsite-cta, data-product, data-shipsite-moment,
 *  data-shipsite-offer) but does not navigate into a failing checkout: the
 *  click reveals an inline notice that the plan becomes purchasable when
 *  cloud renders launch, with the waitlist (contact) link beside it. */
export default function PlanLaunchButton({ label, product, offer, primary, notice, noticeLinkLabel, noticeHref }: PlanLaunchButtonProps) {
  const [open, setOpen] = useState(false);
  const noticeId = `plan-launch-${product}`;
  return (
    <p className="ss-plan-action">
      <button
        type="button"
        className={primary ? "ss-primary" : "ss-secondary"}
        data-shipsite-cta=""
        data-product={product}
        data-shipsite-moment="page"
        data-shipsite-offer={offer}
        aria-expanded={open}
        aria-controls={noticeId}
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      {open ? (
        <span className="ss-plan-terms ss-launch-note" role="status" id={noticeId}>
          {notice} <a href={noticeHref}>{noticeLinkLabel}</a>
        </span>
      ) : null}
    </p>
  );
}
