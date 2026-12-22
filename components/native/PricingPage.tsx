import { Chrome, Faqs, Sections } from "./PageKit";
import { Section } from "../Layout";
import CheckoutErrorNotice from "../CheckoutErrorNotice";
import BillingPortalEntry from "./BillingPortalEntry";
import type { NativeRouteProps } from "./registry";

export default function PricingPage({ content, config }: NativeRouteProps) {
  return (
    <Chrome config={config}>
      <Section level={1} id="top" title={content.h1} lead={content.heroText}>
        <CheckoutErrorNotice />
        {content.ctas.map((c, i) => (
          <a key={i} className={c.primary ? "ss-primary" : "ss-secondary"} href={c.href} data-shipsite-cta="">{c.label}</a>
        ))}
        <BillingPortalEntry />
      </Section>
      <Sections sections={content.sections} />
      <Faqs faq={content.faq} />
    </Chrome>
  );
}
