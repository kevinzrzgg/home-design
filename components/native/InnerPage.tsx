import { SimplePage } from "./PageKit";
import type { NativeRouteProps } from "./registry";

export default function InnerPage({ content, config }: NativeRouteProps) {
  return <SimplePage content={content} config={config} />;
}
