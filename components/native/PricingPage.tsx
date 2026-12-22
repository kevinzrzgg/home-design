import { Chrome, Faqs, Sections } from "./PageKit";
import { PlanCard, Plans, Section } from "../Layout";
import type { NativeRouteProps } from "./registry";

type PlanItem = { title?: string; body?: string };

/**
 * The one checkout link per tier for sale, per the pricing contract: monthly and yearly cards both
 * stay in the page's HTML and the period switch shows one set at a time. Prices and sentences are
 * the page's own copy (content/pricing.json), untouched; the links only start selling.
 */
const CHECKOUT_TIERS: Record<string, { tier: string; price: string; period: string; billing?: "month" | "year"; featured?: boolean; label: string }> = {
  "Pro": { tier: "pro", price: "$9", period: "a month", billing: "month", featured: true, label: "Get Pro" },
  "Pro, billed yearly": { tier: "pro-annual", price: "$90", period: "a year", billing: "year", label: "Get Pro yearly" },
  "Studio": { tier: "studio", price: "$24", period: "a month", billing: "month", label: "Get Studio" },
  "Studio, billed yearly": { tier: "studio-annual", price: "$240", period: "a year", billing: "year", label: "Get Studio yearly" },
  "20 Credits": { tier: "credits-20", price: "$5.90", period: "once", label: "Get 20 credits" },
};

function checkoutLink(tier: string, label: string) {
  return (
    <a
      className="ss-primary"
      href={`/api/pay/checkout?plan=${tier}`}
      data-shipsite-checkout=""
      data-product={tier}
      data-shipsite-cta=""
      data-shipsite-moment="page"
      rel="nofollow"
    >
      {label}
    </a>
  );
}

export default function PricingPage({ content, config }: NativeRouteProps) {
  const sections = content.sections ?? [];
  const plans = sections.find((s) => s.id === "plans");
  const rest = sections.filter((s) => s !== plans);
  const items = (plans?.items ?? []) as PlanItem[];
  const cards = items.map((item, i) => {
    const tier = item.title ? CHECKOUT_TIERS[item.title] : undefined;
    return (
      <PlanCard
        key={i}
        name={item.title}
        price={tier ? tier.price : "$0"}
        period={tier ? tier.period : "for as long as you like"}
        terms={item.body}
        billing={tier?.billing}
        featured={tier?.featured}
        action={
          tier ? (
            checkoutLink(tier.tier, tier.label)
          ) : (
            <a className="ss-secondary" href="/">Use the free tool</a>
          )
        }
      />
    );
  });

  return (
    <Chrome config={config}>
      <Section level={1} id="top" title={content.h1} lead={content.heroText}>
        {content.ctas.map((c, i) => (
          <a key={i} className={c.primary ? "ss-primary" : "ss-secondary"} href={c.href}>{c.label}</a>
        ))}
      </Section>
      {plans ? (
        <Section id={plans.id} title={plans.title} lead={plans.body}>
          <Plans periods={{ month: "Monthly", year: "Yearly" }}>{cards}</Plans>
        </Section>
      ) : null}
      <Sections sections={rest} />
      <Faqs faq={content.faq} />
    </Chrome>
  );
}
