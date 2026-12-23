import { Chrome, DataTable, Rich } from "./PageKit";
import { Points, Section, type Point } from "../Layout";
import { uiStringsFor } from "../../lib/ui-strings";
import type { PageSection } from "../../lib/content";
import type { NativeRouteProps } from "./registry";

/** The about page: the four sections read in one column, with a sticky aside
 *  beside them that hands the reader back to the tool on the home page. */
export default function AboutPage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const render = (s: PageSection) => (
    <Section key={s.id} id={s.id} title={s.title} lead={s.body}>
      {s.table ? <DataTable table={s.table} /> : null}
      {s.steps ? (
        <Points ordered items={s.steps.map((st): Point => ({ title: st.title, text: <Rich text={st.body} /> }))} />
      ) : null}
    </Section>
  );
  return (
    <Chrome config={config} path={route.path}>
      <Section level={1} id="top" title={content.h1} lead={content.heroText || undefined} />
      <div className="hd-split">
        <div className="hd-split-main">{content.sections.map(render)}</div>
        <aside className="hd-split-aside" aria-label={t.aboutAsideLabel}>
          <div className="hd-aside-card">
            <p className="hd-card-mark"><span className="hd-seamdot" aria-hidden="true" /></p>
            <h2>{t.aboutAsideTitle}</h2>
            <p><a className="hd-aside-link" href="/#tool">{t.aboutAsideLink}</a></p>
            <p className="hd-aside-hint">{t.aboutAsideHint}</p>
          </div>
        </aside>
      </div>
    </Chrome>
  );
}
