import { Chrome, DataTable, Rich, Updated } from "./PageKit";
import { Cards, Faq, Section, type FaqEntry } from "../Layout";
import CheckoutErrorNotice from "../CheckoutErrorNotice";
import ManageSubscriptionLink from "./ManageSubscriptionLink";
import PayEvents from "./PayEvents";
import { uiStringsFor } from "../../lib/ui-strings";
import type { PageSection } from "../../lib/content";
import type { NativeRouteProps } from "./registry";

type CheckoutCta = { label: string; href: string; primary?: boolean; action?: string; product?: string };
type LaunchCta = { label: string; primary?: boolean; href: string };

/** How each approved plan card typesets. The title's price words split into
 *  the big figure, the period and the terms line; a yearly card leads with
 *  its monthly equivalent and states the billed-a-year price beside it; the
 *  Pro card leads with the $3.99 first month and the regular price struck.
 *  Monthly and yearly sets both stay in the HTML: the billing toggle only
 *  swaps which set shows. */
type CardLook = {
  product: string;
  billing?: string;
  amount: string;
  period: string;
  regular?: string;
  terms?: string;
  /** The plan's price per cloud image, so the buyer can compare sizes directly. */
  unit?: string;
  offer: string;
  featured?: boolean;
};

const CARD_LOOK: Record<string, CardLook> = {
  Free: { product: "free", amount: "$0", period: "", offer: "free" },
  Pro: {
    product: "pro",
    billing: "month",
    amount: "$3.99",
    period: "the first month",
    regular: "$9",
    terms: "first-time customers only",
    unit: "$0.225 a cloud image",
    offer: "pro-intro",
    featured: true,
  },
  "Pro yearly": { product: "pro-annual", billing: "year", amount: "$7.50", period: "a month", terms: "$90 a year, save 17%", offer: "pro-annual" },
  Studio: { product: "studio", billing: "month", amount: "$29", period: "a month", offer: "studio" },
  "Studio yearly": { product: "studio-annual", billing: "year", amount: "$24.17", period: "a month", terms: "$290 a year, save 17%", offer: "studio-annual" },
  "Credit pack": { product: "pack", amount: "$3.99", period: "once", unit: "$0.40 a cloud image", offer: "pack" },
};

/** The pricing page: the billing toggle and the four kinds a buyer picks among (free, Pro, Studio,
 *  credit pack) as cards open the first screen under the title; the comparison table,
 * and the billing FAQ. Each paid card's call to action is its real checkout
 * link (one per tier, monthly and yearly alike; the billing toggle only swaps
 * which set shows); the featured Pro card wears the brass band and keeps the
 * page's only filled button; the free card carries none. */
export default function PricingPage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const planItems = content.sections.find((s) => s.id === "plans")?.items;
  const ctas = content.ctas as CheckoutCta[];
  const ctaFor = new Map<string, LaunchCta>();
  for (const c of ctas) {
    if (c.action === "checkout" && c.product) {
      ctaFor.set(c.product, { label: c.label, primary: c.primary, href: c.href });
    }
  }

  const card = (item: { title: string; body: string; spec?: string }) => {
    const dash = item.title.indexOf(" — ");
    const name = dash === -1 ? item.title : item.title.slice(0, dash);
    const look = CARD_LOOK[name];
    if (!look) return null;
    const cta = ctaFor.get(look.product);
    return (
      <article key={name} className="ss-plan" data-plan={look.product} data-billing={look.billing} data-featured={look.featured ? "" : undefined}>
        <h3 className="ss-plan-name">{name}</h3>
        <p className="ss-plan-price" data-shipsite-plan-option="" data-product={look.product}>
          <span className="ss-plan-amount">{look.amount}</span>
          {look.regular ? <s>{look.regular}</s> : null}
          {look.period ? <span className="ss-plan-period">{look.period}</span> : null}
        </p>
        {look.terms ? <p className="ss-plan-terms">{look.terms}</p> : null}
        <ul className="ss-plan-features">
          {item.body.split(/(?<=[.?!])\s+/).map((sentence, i) => (
            <li key={i}>
              <Rich text={sentence} />
            </li>
          ))}
        </ul>
        {item.spec ? <p className="ss-plan-terms">{item.spec}</p> : null}
        {cta ? (
          <p className="ss-plan-action">
            <a
              href={cta.href}
              data-shipsite-checkout=""
              data-product={look.product}
              className={cta.primary ? "ss-primary" : "ss-secondary"}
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
        {planItems?.length ? (
          <div className="ss-plans-wrap hd-mat">
            <fieldset className="ss-plan-periods">
              <legend>{t.billingLegend}</legend>
              <label>
                <input type="radio" name="hd-billing" value="month" defaultChecked />
                <span>{t.periodMonthly}</span>
              </label>
              <label>
                <input type="radio" name="hd-billing" value="year" />
                <span>{t.periodYearly}</span>
                <span className="ss-plan-save">{t.billingSave}</span>
              </label>
            </fieldset>
            <div className="ss-plans">
              {planItems.map((it) => card({ title: it.title, body: it.body, spec: it.spec }))}
            </div>
            <p className="ss-plan-terms ss-launch-note" data-shipsite-launch-note="">
              {t.checkoutLaunchNote}
            </p>
          </div>
        ) : null}
      </Section>
      <Updated date={content.dateModified} />
      {content.sections.map((s: PageSection) => {
        if (s.id === "plans") {
          return (
            <Section key={s.id} id="plans" title={s.title} lead={s.body}>
              {s.table ? (
                <>
                  <div className="ss-scroll">
                    <DataTable table={s.table} />
                  </div>
                  {(s.table as { lastCheckedAt?: string }).lastCheckedAt ? (
                    <p className="hd-table-checked">
                      {t.plansChecked}{" "}
                      <time dateTime={(s.table as { lastCheckedAt?: string }).lastCheckedAt}>
                        {(s.table as { lastCheckedAt?: string }).lastCheckedAt}
                      </time>
                    </p>
                  ) : null}
                </>
              ) : null}
              <ManageSubscriptionLink />
            </Section>
          );
        }
        if (s.id === "faq") {
          return (
            <Section key={s.id} id={s.id} title={s.title} lead={s.body}>
              <Faq items={(content.faq ?? []).map((f): FaqEntry => ({ question: f.question, answer: <Rich text={f.answer} /> }))} />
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
                    <p>
                      <Rich text={it.body} />
                    </p>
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
