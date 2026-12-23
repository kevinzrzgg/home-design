import { Chrome, Sections } from "./PageKit";
import { Section } from "../Layout";
import CheckoutErrorNotice from "../CheckoutErrorNotice";
import CheckoutViewTracker from "../CheckoutViewTracker";
import { uiStringsFor } from "../../lib/ui-strings";
import type { NativeRouteProps } from "./registry";

/** The checkout page: where a purchase returns. The notice reports the return's
 *  state (paid, unavailable or error), then the copy explains how checkout
 *  works, what a plan buys and what to do when a payment goes wrong. */
export default function CheckoutPage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  return (
    <Chrome config={config} path={route.path}>
      {/* The checkout-opened measurement point: one checkout_page_view per page load. */}
      <CheckoutViewTracker />
      <Section level={1} id="top" title={content.h1} lead={content.heroText || undefined}>
        <CheckoutErrorNotice t={t} />
      </Section>
      <Sections sections={content.sections} />
    </Chrome>
  );
}
