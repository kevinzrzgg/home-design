import { Chrome, DataTable, Rich, Updated } from "./PageKit";
import { Cards, Faq, Section, type FaqEntry } from "../Layout";
import CheckoutErrorNotice from "../CheckoutErrorNotice";
import ManageSubscriptionLink from "./ManageSubscriptionLink";
import PayEvents from "./PayEvents";
import { uiStringsFor } from "../../lib/ui-strings";
import type { PageSection } from "../../lib/content";
import type { NativeRouteProps } from "./registry";

type CheckoutCta = { label: string; href: string; primary?: boolean; action?: string; product?: string };
type LaunchCta = { label: string; primary?: boolean };

/** How each approved plan card typesets. The title's price words split into
 *  the big figure, the period and the terms line; a yearly card leads with
 *  its monthly equivalent and states the billed-a-year price beside it; the
 *  Pro card leads with the $3.99 first month and the regular price struck.
 *  Monthly and yearly faces both stay in the HTML: each card's own Annual
 *  switch (the owner's third mock: top right of the card) swaps the face. */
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
  "Pro yearly": { product: "pro-annual", billing: "year", amount: "$7.50", period: "a month", terms: "$90 a year, save 17%", unit: "$0.19 a cloud image", offer: "pro-annual" },
  Studio: { product: "studio", billing: "month", amount: "$29", period: "a month", unit: "$0.19 a cloud render", offer: "studio" },
  "Studio yearly": { product: "studio-annual", billing: "year", amount: "$24.17", period: "a month", terms: "$290 a year, save 17%", unit: "$0.16 a cloud render", offer: "studio-annual" },
  "Credit pack": { product: "pack", amount: "$3.99", period: "once", unit: "$0.40 a cloud image", offer: "pack" },
};

/** The pricing page: the four kinds a buyer picks among (free, Pro, Studio,
 *  credit pack) as cards, each Pro/Studio card carrying its own Annual
 *  switch, plus the comparison table and the billing FAQ. Each paid card's
 *  own button is a real checkout link on the owner's hosted checkout (the
 *  plan is purchasable today); the featured Pro card wears the brass band
 *  and keeps the page's only filled button; the free card carries none. */
export default function PricingPage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const ctas = content.ctas as CheckoutCta[];
  const ctaFor = new Map<string, LaunchCta>();
  for (const c of ctas) {
    if (c.action === "checkout" && c.product) {
      ctaFor.set(c.product, { label: c.label, primary: c.primary });
    }
  }

  type PlanFace = { title: string; body: string };
  // One card per plan kind; the monthly and yearly content both stay in the
  // card as faces, and the card's own Annual switch picks the face (the
  // owner's third mock: the switch sits at the top right of each card that
  // has both periods).
  const planGroups = (s: PageSection) => {
    const groups: Array<{ name: string; month: PlanFace; year?: PlanFace }> = [];
    for (const it of s.items ?? []) {
      const dash = it.title.indexOf(" — ");
      const name = dash === -1 ? it.title : it.title.slice(0, dash);
      if (name.endsWith(" yearly")) {
        const base = groups.find((g) => g.name === name.slice(0, -" yearly".length));
        if (base) base.year = { title: it.title, body: it.body };
        continue;
      }
      if (!CARD_LOOK[name]) continue;
      groups.push({ name, month: { title: it.title, body: it.body } });
    }
    return groups;
  };

  const face = (item: PlanFace, look: CardLook) => {
    const cta = ctaFor.get(look.product);
    const dash = item.title.indexOf(" — ");
    return (
      <div className="ss-plan-face" data-billing={look.billing === "year" ? "year" : "month"}>
        {look.billing === "year" ? (
          <p className="ss-plan-face-name">{dash === -1 ? item.title : item.title.slice(0, dash)}</p>
        ) : null}
        <p className="ss-plan-price" data-shipsite-plan-option="" data-product={look.product}>
          <span className="ss-plan-amount">{look.amount}</span>
          {look.regular ? <s>{look.regular}</s> : null}
          {look.period ? <span className="ss-plan-period">{look.period}</span> : null}
        </p>
        {look.terms ? <p className="ss-plan-terms">{look.terms}</p> : null}
        {look.unit ? <p className="ss-plan-unit">{look.unit}</p> : null}
        <p>
          <Rich text={item.body} />
        </p>
        {cta ? (
          <p className="ss-plan-action">
            <a
              href={`/api/pay/checkout?plan=${look.product}`}
              data-shipsite-checkout=""
              data-product={look.product}
              data-shipsite-offer={look.offer}
              data-shipsite-cta=""
              data-shipsite-moment="page"
              className={cta.primary ? "ss-primary" : "ss-secondary"}
            >
              {cta.label}
            </a>
          </p>
        ) : null}
      </div>
    );
  };

  const card = (g: { name: string; month: PlanFace; year?: PlanFace }) => {
    const monthLook = CARD_LOOK[g.name];
    const yearLook = g.year ? CARD_LOOK[`${g.name} yearly`] : undefined;
    const inputId = `hd-annual-${g.name.toLowerCase().replace(/\s+/g, "-")}`;
    return (
      <article key={g.name} className="ss-plan" data-plan={g.name} {...(monthLook.featured ? { "data-featured": "" } : {})}>
        <div className="ss-plan-head">
          <h3 className="ss-plan-name">{g.name}</h3>
          {g.year && yearLook ? (
            <label className="hd-annual-toggle" htmlFor={inputId}>
              <input id={inputId} className="hd-annual-input" type="checkbox" />
              <span>Annual</span>
              <span className="ss-plan-save">{t.billingSave}</span>
            </label>
          ) : null}
        </div>
        {face(g.month, monthLook)}
        {g.year && yearLook ? face(g.year, yearLook) : null}
      </article>
    );
  };

  return (
    <Chrome config={config} path={route.path}>
      <PayEvents />
      <Section level={1} id="top" className="ss-pricing-top" title={content.h1} lead={content.heroText}>
        <CheckoutErrorNotice t={t} />
      </Section>
      <Updated date={content.dateModified} />
      {content.sections.map((s: PageSection) => {
        if (s.id === "plans") {
          return (
            <Section key={s.id} id={s.id} title={s.title} lead={s.body}>
              {s.items?.length ? (
                <div className="ss-plans-wrap hd-mat">
                  <div className="ss-plans">{planGroups(s).map((g) => card(g))}</div>
                  <p className="ss-plan-terms ss-launch-note" data-shipsite-launch-note="">
                    {t.checkoutLaunchNote}
                  </p>
                </div>
              ) : null}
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
