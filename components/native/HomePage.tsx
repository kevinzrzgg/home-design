import { Chrome, Faqs, Rich, Sections } from "./PageKit";
import { Closing, HeroTool } from "../Layout";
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
      <Closing
        id="start"
        title="Try it on your own room"
        line="Your photo is all it takes to start."
        action={<a className="ss-primary" href="#tool">Redesign my room</a>}
      />
    </Chrome>
  );
}
