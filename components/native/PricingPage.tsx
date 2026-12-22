import { Chrome, Faqs, Sections } from "./PageKit";
import { Section } from "../Layout";
import CheckoutErrorNotice from "../CheckoutErrorNotice";
import ManageSubscriptionLink from "./ManageSubscriptionLink";
import type { NativeRouteProps } from "./registry";

export default function PricingPage({ content, config }: NativeRouteProps) {
  return (
    <Chrome config={config}>
      <Section level={1} id="top" className="ss-pricing-top" title={content.h1} lead={content.heroText}>
        <CheckoutErrorNotice />
        {content.ctas.map((c, i) => (
          <a key={i} className={c.primary ? "ss-primary" : "ss-secondary"} href={c.href} data-shipsite-cta="">{c.label}</a>
        ))}
      </Section>
      <Sections
        sections={content.sections}
        tail={(s) => (s.id === "plans" ? <ManageSubscriptionLink /> : null)}
      />
      <Faqs faq={content.faq} />
    </Chrome>
  );
}
