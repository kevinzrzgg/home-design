import type { ComponentType } from "react";
import type { Route, SiteConfig } from "../../lib/site-config";
import type { PageContent } from "../../lib/content";
import HomePage from "./HomePage";
import PricingPage from "./PricingPage";
import InnerPage from "./InnerPage";
import ContactPage from "./ContactPage";

export type NativeRouteProps = {
  route: Route;
  content: PageContent;
  config: SiteConfig;
};

export const nativeRoutes: Record<string, ComponentType<NativeRouteProps>> = {
  "/": HomePage,
  "/pricing/": PricingPage,
  "/about/": InnerPage,
  "/contact/": ContactPage,
  "/privacy/": InnerPage,
  "/terms/": InnerPage,
  "/checkout/": InnerPage,
  "/cookies/": InnerPage,
  "/refund/": InnerPage,
};
