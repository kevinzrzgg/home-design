import { Chrome, Faqs, Rich, Sections } from "./PageKit";
import { Cards, Section } from "../Layout";
import CheckoutErrorNotice from "../CheckoutErrorNotice";
import type { NativeRouteProps } from "./registry";

/** Every tier for sale gets its own checkout link; the card copy stays as approved. */
const TIERS: Record<string, { tier: string; label: string }> = {
  "Pro": { tier: "pro", label: "Get Pro — $2.90 first month, then $9/month" },
  "Pro, billed yearly": { tier: "pro-annual", label: "Get Pro, billed yearly" },
  "Studio": { tier: "studio", label: "Get Studio" },
  "Studio, billed yearly": { tier: "studio-annual", label: "Get Studio, billed yearly" },
  "20 Credits": { tier: "credits-20", label: "Buy 20 credits — $5.90" },
};

export default function PricingPage({ content, config }: NativeRouteProps) {
  return (
    <Chrome config={config}>
      <Section level={1} id="top" title={content.h1} lead={content.heroText}>
        <CheckoutErrorNotice />
        {content.ctas.map((c, i) => (
          <a key={i} className={c.primary ? "ss-primary" : "ss-secondary"} href={c.href} data-shipsite-cta="">{c.label}</a>
        ))}
      </Section>
      {content.sections.map((s) =>
        s.id === "plans" && s.items ? (
          <Section key={s.id} id={s.id} title={s.title} lead={s.body}>
            <Cards>
              {s.items.map((it, i) => {
                const t = TIERS[it.title];
                return (
                  <article key={i} className="ss-card">
                    <h3>{it.title}</h3>
                    {it.price ? (
                      <>
                        <p className="ss-plan-price"><span className="ss-plan-amount">{it.price.amount}</span>{it.price.regular ? <s>{it.price.regular}</s> : null}</p>
                        {it.price.note ? <p className="ss-plan-period">{it.price.note}</p> : null}
                      </>
                    ) : null}
                    <p><Rich text={it.body} /></p>
                    {t ? (
                      <p className="ss-plan-action">
                        <a className="ss-primary" href={`/api/pay/checkout?plan=${t.tier}`} data-shipsite-checkout="" data-product={t.tier}>{t.label}</a>
                      </p>
                    ) : null}
                  </article>
                );
              })}
            </Cards>
          </Section>
        ) : null,
      )}
      <Sections sections={content.sections.filter((s) => s.id !== "plans")} />
      <Faqs faq={content.faq} />
    </Chrome>
  );
}
