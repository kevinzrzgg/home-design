import { SimplePage } from "./PageKit";
import type { NativeRouteProps } from "./registry";

/** The guide page: the copy's hero, sections and FAQ through the shared page kit. */
export default function AiRoomDesignPage({ content, config, route }: NativeRouteProps) {
  return <SimplePage content={content} config={config} path={route.path} />;
}
