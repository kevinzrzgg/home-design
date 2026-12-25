import { Chrome, Rich } from "./PageKit";
import { Cards, Section } from "../Layout";
import { ContactForm } from "./ContactForm";
import { uiStringsFor } from "../../lib/ui-strings";
import type { PageSection } from "../../lib/content";
import type { NativeRouteProps } from "./registry";

const GUIDE_IDS = ["a-result-that-looks-wrong", "billing-and-paid-plans"];
const CARD_IDS = ["privacy-and-deletion", "feature-ideas"];

/** The contact page: the message form leads, with the two "before you write"
 *  guides beside it; the remaining guides follow as cards and a closing note. */
export default function ContactPage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const form = content.sections.find((s) => s.id === "write-through-the-form");
  const guides = content.sections.filter((s) => GUIDE_IDS.includes(s.id));
  const cards = content.sections.filter((s) => CARD_IDS.includes(s.id));
  const closing = content.sections.find((s) => s.id === "what-we-cannot-help-with");
  return (
    <Chrome config={config} path={route.path}>
      <Section level={1} id="top" title={content.h1} lead={content.heroText || undefined} />
      {form ? (
        <Section
          id={form.id}
          title={form.title}
          lead={form.body}
          aside={
            guides.length ? (
              <div className="hd-guides">
                {guides.map((g) => (
                  <article key={g.id} id={g.id} className="hd-guide">
                    <h3>{g.title}</h3>
                    <p><Rich text={g.body} /></p>
                  </article>
                ))}
              </div>
            ) : undefined
          }
        >
          <ContactForm />
        </Section>
      ) : null}
      {cards.length ? (
        <section className="ss-section ss-lines" aria-label={t.contactGuidesLabel}>
          <div className="ss-container">
            <div className="ss-body">
              <Cards>
                {cards.map((s) => (
                  <article key={s.id} id={s.id} className="ss-card">
                    <h2>{s.title}</h2>
                    <p><Rich text={s.body} /></p>
                  </article>
                ))}
              </Cards>
            </div>
          </div>
        </section>
      ) : null}
      {closing ? <Section id={closing.id} title={closing.title} lead={closing.body} /> : null}
    </Chrome>
  );
}
