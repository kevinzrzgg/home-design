import { Cards, HeroTool, Points, Section, type Point } from "../Layout";
import { Chrome, DataTable, Faqs, Rich } from "./PageKit";
import RoomRestyle from "./RoomRestyle";
import { uiStringsFor } from "../../lib/ui-strings";
import type { PageSection } from "../../lib/content";
import type { NativeRouteProps } from "./registry";

/** One muted swatch per style card, in the order the copy lists them. */
const SWATCH = ["#8fa3a0", "#b3743c", "#c9c2b4", "#6b6152"];

/**
 * The home page: the tool is the first screen (one headline line, the workbench),
 * then the sections follow the visitor's questions in the order the content
 * holds them: how it works, the four styles, what stays free and private, who
 * it is for, and the way back to the tool. Sections render in the content
 * array's order, so the Studio can reorder them without touching code.
 */
export default function HomePage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const primary = content.ctas.find((c) => c.primary) ?? { label: "", href: "#tool", primary: true };
  const secondary = content.ctas.find((c) => !c.primary);

  const mediaFor = (s: PageSection) =>
    s.image ? (
      <figure className="hd-media">
        <img src={s.image.src} alt={s.image.alt} loading="lazy" />
        {s.image.caption ? <figcaption>{s.image.caption}</figcaption> : null}
        {s.image.credit ? <span className="hd-credit">{s.image.credit}</span> : null}
      </figure>
    ) : undefined;

  const render = (s: PageSection) => {
    if (s.id === "tool-explanation") {
      const stepPoint = (st: { title?: string; body: string }): Point => ({ title: st.title, text: <Rich text={st.body} /> });
      return (
        <Section id={s.id} title={s.title} lead={s.body}>
          <figure className="hd-flow">
            <span className="hd-flow-step">Your photo</span>
            <span className="hd-flow-arrow" aria-hidden="true">→</span>
            <span className="hd-flow-step">One of four styles</span>
            <span className="hd-flow-arrow" aria-hidden="true">→</span>
            <span className="hd-flow-step">Before-and-after pair</span>
          </figure>
          {s.steps ? (
            <>
              <Points ordered items={s.steps.slice(0, 2).map(stepPoint)} />
              {/* The promise of steps 1–2, drawn once instead of three screens of prose:
                  the same schematic room before and after a style — walls, floor and
                  furniture move, shape and perspective do not. */}
              <figure className="hd-media hd-before-after">
                <div className="hd-ba-rooms">
                  <span className="hd-ba-panel">
                    <span className="hd-ba-label">Your photo</span>
                    <span className="hd-room hd-room-before" aria-hidden="true">
                      <span className="hd-room-window" />
                      <span className="hd-room-sofa" />
                      <span className="hd-room-floor" />
                    </span>
                  </span>
                  <span className="hd-ba-panel">
                    <span className="hd-ba-label">One style, applied</span>
                    <span className="hd-room hd-room-after" aria-hidden="true">
                      <span className="hd-room-window" />
                      <span className="hd-room-sofa" />
                      <span className="hd-room-floor" />
                    </span>
                  </span>
                </div>
                <figcaption>Steps 1 and 2 in one picture: the room keeps its shape and perspective while the wall treatment, floor and furniture move toward the style you picked.</figcaption>
              </figure>
              <Points ordered className="hd-steps-continue" items={s.steps.slice(2).map(stepPoint)} />
            </>
          ) : null}
        </Section>
      );
    }
    if (s.id === "what-you-can-try") {
      return (
        <Section id={s.id} title={s.title} lead={s.body} aside={mediaFor(s)}>
          {s.items ? (
            <Cards>
              {s.items.map((it, i) => (
                <article key={i} className="ss-card hd-style-card">
                  <p className="hd-card-mark">
                    <span className="hd-seamdot" aria-hidden="true" />
                    <span className="hd-swatch" aria-hidden="true" style={{ background: SWATCH[i % SWATCH.length] }} />
                  </p>
                  <h3>{it.title}</h3>
                  <p><Rich text={it.body} /></p>
                </article>
              ))}
            </Cards>
          ) : null}
        </Section>
      );
    }
    if (s.id === "free-and-private") {
      return (
        <Section id={s.id} title={s.title} band aside={mediaFor(s)}>
          <p><Rich text={s.body} /></p>
        </Section>
      );
    }
    if (s.id === "who-it-is-for") {
      return (
        <Section id={s.id} title={s.title} lead={s.body}>
          {s.table ? <DataTable table={s.table} /> : null}
        </Section>
      );
    }
    if (s.id === "start-now") {
      return (
        <Section id={s.id} title={s.title}>
          <p><Rich text={s.body} /></p>
          <div className="ss-actions">
            <a className="ss-primary hd-primary" href={primary.href}>{primary.label}</a>
            {secondary ? (
              <a className="ss-secondary hd-secondary" href={secondary.href}>{secondary.label}</a>
            ) : null}
          </div>
        </Section>
      );
    }
    return (
      <Section id={s.id} title={s.title} lead={s.body} aside={mediaFor(s)}>
        {s.items ? (
          <Cards>
            {s.items.map((it, i) => (
              <article key={i} className="ss-card">
                <h3>{it.title}</h3>
                <p><Rich text={it.body} /></p>
              </article>
            ))}
          </Cards>
        ) : null}
      </Section>
    );
  };

  return (
    <Chrome config={config} path={route.path}>
      <HeroTool title={content.h1} intro={content.heroText}>
        <RoomRestyle t={t} />
      </HeroTool>
      {content.dateModified ? (
        <div className="ss-container">
          <p className="hd-updated">
            Last updated{" "}
            <time dateTime={content.dateModified}>
              {new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(
                new Date(`${content.dateModified}T00:00:00`),
              )}
            </time>
          </p>
        </div>
      ) : null}
      {content.sections.filter((s) => s.id !== "start-now").map((s) => render(s))}
      <Faqs faq={content.faq} />
      {content.sections.filter((s) => s.id === "start-now").map((s) => render(s))}
    </Chrome>
  );
}
