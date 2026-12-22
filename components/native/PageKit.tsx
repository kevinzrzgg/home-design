import { Fragment, type ReactNode } from "react";
import { Brand, Cards, Faq, Footer, Header, Points, Section, type FaqEntry, type Point } from "../Layout";
import { AccountArea } from "../AccountArea";
import type { PageContent, PageSection } from "../../lib/content";
import type { SiteConfig } from "../../lib/site-config";

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;
const SAFE = /^(?:[/#?]|https?:\/\/|mailto:)/i;

/** Copy as written: its markdown links become links; anything else stays plain. */
export function Rich({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let last = 0, m: RegExpExecArray | null, k = 0;
  LINK.lastIndex = 0;
  while ((m = LINK.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(SAFE.test(m[2]) ? <a key={k++} href={m[2]}>{m[1]}</a> : m[1]);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}

export function linkList(config: SiteConfig, withPricing = true) {
  const links = [<a key="t" href="/">{config.brandName}</a>, <a key="p" href="/pricing/">Pricing</a>, <a key="a" href="/about/">About</a>, <a key="c" href="/contact/">Contact</a>];
  return withPricing ? links : links.filter((l) => l.key !== "p");
}

export const LEGAL: [string, string][] = [["Privacy Policy", "/privacy/"], ["Terms of Service", "/terms/"], ["Cookie Policy", "/cookies/"], ["Refund and Cancellation Policy", "/refund/"]];

/** Header, skip link and footer every page shares: the contact email is in the footer of each. */
export function Chrome({ config, children }: { config: SiteConfig; children: ReactNode }) {
  const brand = <Brand name={config.brandName} />;
  const groups = [
    { title: "Product", links: [<a key="h" href="/">Home Design</a>, <a key="p" href="/pricing/">Pricing</a>] },
    { title: "Site", links: [<a key="a" href="/about/">About</a>, <a key="c" href="/contact/">Contact</a>] },
    { title: "Legal", links: LEGAL.map(([t, h]) => <a key={h} href={h}>{t}</a>) },
  ];
  return (
    <>
      <a className="ss-skip" href="#main">Skip to content</a>
      <Header brand={brand} links={linkList(config).filter((l) => l.key !== "t")} actions={<AccountArea />} />
      <main id="main">{children}</main>
      <Footer smallprint={<span>© {new Date().getFullYear()} {config.brandName}. Questions? <a href="/contact/">Contact us</a>.</span>}>
        {groups.map((g) => (
          <div key={g.title} className="ss-footer-col">
            <h3>{g.title}</h3>
            <ul>{g.links.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </div>
        ))}
      </Footer>
    </>
  );
}

export function DataTable({ table }: { table: NonNullable<PageSection["table"]> }) {
  return (
    <table>
      {table.caption ? <caption>{table.caption}</caption> : null}
      <thead><tr>{table.columns.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
      <tbody>{table.rows.map((r, i) => <tr key={i}>{r.cells.map((cell, j) => j === 0 ? <th key={j} scope="row">{cell}</th> : <td key={j}>{cell}</td>)}</tr>)}</tbody>
    </table>
  );
}

/** The copy's sections in their order: body, items as cards, steps as ordered points, tables. */
export function Sections({ sections }: { sections: PageSection[] }) {
  return (
    <>
      {sections.map((s) => (
        <Section key={s.id} id={s.id} title={s.title} lead={s.body}>
          {s.steps ? <Points ordered items={s.steps.map((st): Point => ({ title: st.title, text: <Rich text={st.body} /> }))} /> : null}
          {s.items ? <Cards>{s.items.map((it, i) => <article key={i} className="ss-card"><h3>{it.title}</h3>{it.price ? (<><p className="ss-plan-price"><span className="ss-plan-amount">{it.price.amount}</span>{it.price.regular ? <s>{it.price.regular}</s> : null}</p>{it.price.note ? <p className="ss-plan-period">{it.price.note}</p> : null}</>) : null}<p><Rich text={it.body} /></p>{it.cta ? (() => {
            let plan = "";
            if (it.cta.href.startsWith("/api/pay/checkout")) { try { plan = new URL(it.cta.href, "https://localhost").searchParams.get("plan") ?? ""; } catch { plan = ""; } }
            return plan
              ? <a className="ss-primary" href={it.cta.href} data-shipsite-checkout data-product={plan}>{it.cta.label}</a>
              : <a className="ss-primary" href={it.cta.href}>{it.cta.label}</a>;
          })() : null}</article>)}</Cards> : null}
          {s.table ? <DataTable table={s.table} /> : null}
          {s.image ? (
            <figure className="ss-figure">
              <img src={s.image.src} alt={s.image.alt} loading="lazy" />
              {s.image.caption ? <figcaption>{s.image.caption}</figcaption> : null}
            </figure>
          ) : null}
        </Section>
      ))}
    </>
  );
}

export function Faqs({ faq }: { faq?: { question: string; answer: string }[] }) {
  if (!faq?.length) return null;
  return <Section id="faq" title="Questions"><Faq items={faq.map((f): FaqEntry => ({ question: f.question, answer: <Rich text={f.answer} /> }))} /></Section>;
}

/** A plain inner page: hero (h1, heroText, ctas), its sections, its FAQ. */
export function SimplePage({ content, config }: { content: PageContent; config: SiteConfig }) {
  return (
    <Chrome config={config}>
      <Section level={1} id="top" title={content.h1} lead={content.heroText}>
        {content.ctas.map((c, i) => <a key={i} className={c.primary ? "ss-primary" : "ss-secondary"} href={c.href}>{c.label}</a>)}
      </Section>
      <Sections sections={content.sections} />
      <Faqs faq={content.faq} />
    </Chrome>
  );
}

export function Prose({ text }: { text: string }) { return <p><Rich text={text} /></p>; }
export { Fragment };
