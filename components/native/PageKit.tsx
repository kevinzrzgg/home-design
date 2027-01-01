import { Fragment, type ReactNode } from "react";
import { Cards, Faq, Points, Section, type FaqEntry, type Point } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";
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

export const LEGAL: [string, string][] = [["Privacy Policy", "/privacy/"], ["Terms of Service", "/terms/"], ["Cookie Policy", "/cookies/"], ["Refund and Cancellation Policy", "/refund/"]];

/** The chrome every page shares: skip link, the site header, main, the site footer. */
export function Chrome({ config, path, children }: { config: SiteConfig; path?: string; children: ReactNode }) {
  return (
    <>
      <a className="ss-skip" href="#main">{uiStringsFor(config.language).skipToContent}</a>
      <SiteHeader config={config} currentPath={path} />
      <main id="main">{children}</main>
      <SiteFooter config={config} />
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

/** The copy's sections in their order: body, items as cards, steps as ordered points, tables. `tail` adds one closing element inside a named section (e.g. the manage entry under the plan cards). */
export function Sections({ sections, tail }: { sections: PageSection[]; tail?: (section: PageSection) => ReactNode }) {
  return (
    <>
      {sections.map((s) => (
        <Section key={s.id} id={s.id} title={s.title} lead={s.body}>
          {s.steps ? <Points ordered items={s.steps.map((st): Point => ({ title: st.title, text: <Rich text={st.body} /> }))} /> : null}
          {s.items ? <Cards>{s.items.map((it, i) => <article key={i} className="ss-card"><h3>{it.title}</h3>{it.price ? (<><p className="ss-plan-price"><span className="ss-plan-amount">{it.price.amount}</span>{it.price.regular ? <s>{it.price.regular}</s> : null}</p>{it.price.note ? <p className="ss-plan-period">{it.price.note}</p> : null}</>) : null}<p><Rich text={it.body} /></p></article>)}</Cards> : null}
          {s.table ? <DataTable table={s.table} /> : null}
          {s.image ? (
            <figure className="ss-figure">
              <img src={s.image.src} alt={s.image.alt} loading="lazy" />
              {s.image.caption ? <figcaption>{s.image.caption}</figcaption> : null}
            </figure>
          ) : null}
          {tail?.(s)}
        </Section>
      ))}
    </>
  );
}

export function Faqs({ faq, title = "Questions" }: { faq?: { question: string; answer: string }[]; title?: string }) {
  if (!faq?.length) return null;
  return <Section id="faq" title={title}><Faq items={faq.map((f): FaqEntry => ({ question: f.question, answer: <Rich text={f.answer} /> }))} /></Section>;
}

/** The "Last updated" line, shared by every page that carries a dateModified. */
export function Updated({ date }: { date?: string }) {
  if (!date) return null;
  return (
    <div className="ss-lines">
      <div className="ss-container">
      <p className="hd-updated">
        Last updated{" "}
        <time dateTime={date}>
          {new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(
            new Date(`${date}T00:00:00`),
          )}
        </time>
      </p>
      </div>
    </div>
  );
}

/** A plain inner page: hero (h1, heroText, ctas), its sections, its FAQ. */
export function SimplePage({ content, config, path, faqTitle }: { content: PageContent; config: SiteConfig; path?: string; faqTitle?: string }) {
  return (
    <Chrome config={config} path={path}>
      <Section level={1} id="top" className="ss-page-hero" title={content.h1} lead={content.heroText}>
        {content.ctas.map((c, i) => <a key={i} className={c.primary ? "ss-primary" : "ss-secondary"} href={c.href}>{c.label}</a>)}
      </Section>
      <Updated date={content.dateModified} />
      <Sections sections={content.sections} />
      <Faqs faq={content.faq} title={faqTitle} />
    </Chrome>
  );
}

export function Prose({ text }: { text: string }) { return <p><Rich text={text} /></p>; }
export { Fragment };
