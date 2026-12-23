import { Chrome, DataTable, Faqs, Rich } from "./PageKit";
import { Cards, Section } from "../Layout";
import CheckoutErrorNotice from "../CheckoutErrorNotice";
import ManageSubscriptionLink from "./ManageSubscriptionLink";
import PayEvents from "./PayEvents";
import { uiStringsFor } from "../../lib/ui-strings";
import type { PageSection } from "../../lib/content";
import type { NativeRouteProps } from "./registry";

type CheckoutCta = { label: string; href: string; primary?: boolean; action?: string; product?: string };

/** The pricing page: the plans as three columns beside the billing toggle, the
 *  comparison table, and the billing FAQ. Each paid card's own button starts
 *  checkout for that plan and period; the free card carries no button. */
export default function PricingPage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const plans = content.sections.find((s) => s.id === "plans");
  const ctas = content.ctas as CheckoutCta[];
  const ctaFor = new Map<string, { label: string; href: string; primary?: boolean }>();
  for (const c of ctas) {
    if (c.action === "checkout" && c.product) {
      ctaFor.set(c.product, { label: c.label, href: `/api/pay/checkout?plan=${c.product}`, primary: c.primary });
    }
  }
  const billing: Record<string, string | undefined> = { free: undefined, pro: "month", "pro-annual": "year", pack: undefined };

  const card = (item: { title: string; body: string }) => {
    const dash = item.title.indexOf(" — ");
    const name = dash === -1 ? item.title : item.title.slice(0, dash);
    const rest = dash === -1 ? "" : item.title.slice(dash + 3);
    const amount = rest.match(/^\$[\d.]+/)?.[0] ?? "";
    const period = amount ? rest.slice(amount.length).trim() : "";
    const product = name === "Pro" ? "pro" : name === "Pro yearly" ? "pro-annual" : name === "Credit pack" ? "pack" : "free";
    const cta = ctaFor.get(product);
    const b = billing[product];
    return (
      <article key={name} className="ss-plan" data-plan={product} data-billing={b} data-featured={product === "pro" ? "" : undefined}>
        <h3 className="ss-plan-name">
          {name}
          {product === "pro" ? <span className="ss-plan-rec">{t.planRec}</span> : null}
        </h3>
        <p className="ss-plan-price" data-shipsite-plan-option="" data-product={product}>
          <span className="ss-plan-amount">{amount}</span>
          {period ? <span className="ss-plan-period">{period}</span> : null}
        </p>
        <p><Rich text={item.body} /></p>
        {cta ? (
          <p className="ss-plan-action">
            <a
              className="ss-primary"
              href={cta.href}
              data-shipsite-checkout=""
              data-product={product}
              data-shipsite-cta=""
              data-shipsite-moment="page"
            >
              {cta.label}
            </a>
          </p>
        ) : null}
      </article>
    );
  };

  return (
    <Chrome config={config} path={route.path}>
      <PayEvents />
      <Section level={1} id="top" className="ss-pricing-top" title={content.h1} lead={content.heroText}>
        <CheckoutErrorNotice t={t} />
        {plans?.items?.length ? (
          <div className="ss-plans-wrap" id={plans.id}>
            <fieldset className="ss-plan-periods">
              <legend>{t.billingLegend}</legend>
              <label>
                <input type="radio" name="hd-billing" value="month" defaultChecked />
                <span>{t.periodMonthly}</span>
              </label>
              <label>
                <input type="radio" name="hd-billing" value="year" />
                <span>{t.periodYearly}</span>
              </label>
            </fieldset>
            <div className="ss-plans">{plans.items.map((it) => card({ title: it.title, body: it.body }))}</div>
          </div>
        ) : null}
      </Section>
      {content.sections.map((s: PageSection) => {
        if (s.id === "plans") {
          return (
            <Section key={s.id} id={s.id} title={s.title} lead={s.body}>
              {s.table ? <DataTable table={s.table} /> : null}
              <ManageSubscriptionLink />
            </Section>
          );
        }
        if (s.id === "faq") {
          return (
            <Section key={s.id} id="billing-faq" title={s.title} lead={s.body}>
              <Faqs faq={content.faq} />
            </Section>
          );
        }
        return (
          <Section key={s.id} id={s.id} title={s.title} lead={s.body}>
            {s.items ? (
              <Cards>
                {s.items.map((it, i) => (
                  <article key={i} className="ss-card">
                    <h3>{it.title}</h3>
                    <p><Rich text={it.body} /></p>
                  </article>
                ))}
              </Cards>
            ) : null}
            {s.table ? <DataTable table={s.table} /> : null}
          </Section>
        );
      })}
    </Chrome>
  );
}
