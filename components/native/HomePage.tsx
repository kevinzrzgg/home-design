import { Chrome, Faqs, Rich, Sections } from "./PageKit";
import { RoomRestyle } from "./RoomRestyle";
import { Section } from "../Layout";
import type { NativeRouteProps } from "./registry";

export default function HomePage({ content, config }: NativeRouteProps) {
  return (
    <Chrome config={config}>
      <Section level={1} id="top" title={content.h1} lead={content.heroText}>
        {content.ctas.map((c, i) => (
          <a key={i} className={c.primary ? "ss-primary" : "ss-secondary"} href={c.href} data-shipsite-cta="">{c.label}</a>
        ))}
      </Section>
      <RoomRestyle />
      <Sections sections={content.sections} />
      <Faqs faq={content.faq} />
      {content.growthSections?.length ? <Sections sections={content.growthSections} /> : null}
    </Chrome>
  );
}
