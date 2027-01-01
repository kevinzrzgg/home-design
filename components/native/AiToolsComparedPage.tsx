import { SimplePage } from "./PageKit";
import type { NativeRouteProps } from "./registry";

/** The comparison page: the copy's hero, sections, tables and FAQ through the shared page kit. */
export default function AiToolsComparedPage({ content, config, route }: NativeRouteProps) {
  return <SimplePage content={content} config={config} path={route.path} faqTitle="Frequently asked questions" />;
}
