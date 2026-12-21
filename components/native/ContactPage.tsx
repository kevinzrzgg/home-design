import { Chrome, Faqs, Rich, Sections } from "./PageKit";
import { ContactForm } from "./ContactForm";
import { Section } from "../Layout";
import type { NativeRouteProps } from "./registry";

export default function ContactPage({ content, config }: NativeRouteProps) {
  const formIndex = content.sections.findIndex((s) => s.id === "form" || /form/i.test(s.title));
  const before = formIndex === -1 ? content.sections : content.sections.slice(0, formIndex);
  const after = formIndex === -1 ? [] : content.sections.slice(formIndex + 1);
  const formTitle = formIndex === -1 ? "Write to us" : content.sections[formIndex].title;
  const formLead = formIndex === -1 ? undefined : content.sections[formIndex].body;
  return (
    <Chrome config={config}>
      <Section level={1} id="top" title={content.h1} lead={content.heroText}>
        {content.ctas.map((c, i) => (
          <a key={i} className={c.primary ? "ss-primary" : "ss-secondary"} href={c.href}>{c.label}</a>
        ))}
      </Section>
      {before.length ? <Sections sections={before} /> : null}
      <Section id="contact-form" title={formTitle} lead={formLead}>
        {formLead ? <Rich text={formLead} /> : null}
        <ContactForm />
      </Section>
      {after.length ? <Sections sections={after} /> : null}
      <Faqs faq={content.faq} />
    </Chrome>
  );
}
