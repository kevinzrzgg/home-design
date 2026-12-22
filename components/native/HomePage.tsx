import { Chrome, Faqs, Rich, Sections } from "./PageKit";
import { HeroTool } from "../Layout";
import { RoomRestyle } from "./RoomRestyle";
import type { NativeRouteProps } from "./registry";

export default function HomePage({ content, config }: NativeRouteProps) {
  return (
    <Chrome config={config}>
      <HeroTool id="tool" title={content.h1} intro={
        <div className="ss-stack">
          <p><Rich text={content.heroText} /></p>
          <div className="ss-cluster">
            {content.ctas.map((c, i) => (
              <a key={i} className={c.primary ? "ss-primary" : "ss-secondary"} href={c.href} data-shipsite-cta="">{c.label}</a>
            ))}
          </div>
        </div>
      }>
        <RoomRestyle />
      </HeroTool>
      <Sections sections={content.sections} />
      <Faqs faq={content.faq} />
    </Chrome>
  );
}
