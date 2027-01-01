import type { ComponentType } from "react";
import type { Route, SiteConfig } from "../../lib/site-config";
import type { PageContent } from "../../lib/content";
import HomePage from "./HomePage";
import PricingPage from "./PricingPage";
import AboutPage from "./AboutPage";
import ContactPage from "./ContactPage";
import CheckoutPage from "./CheckoutPage";
import InnerPage from "./InnerPage";
import AiRoomDesignPage from "./AiRoomDesignPage";
import AiToolsComparedPage from "./AiToolsComparedPage";

export type NativeRouteProps = {
  route: Route;
  content: PageContent;
  config: SiteConfig;
};

export const nativeRoutes: Record<string, ComponentType<NativeRouteProps>> = {
  "/": HomePage,
  "/pricing/": PricingPage,
  "/about/": AboutPage,
  "/contact/": ContactPage,
  "/checkout/": CheckoutPage,
  "/privacy/": InnerPage,
  "/terms/": InnerPage,
  "/cookies/": InnerPage,
  "/refund/": InnerPage,
  "/acceptable-use/": InnerPage,
  "/help/": InnerPage,
  "/ai-room-design/": AiRoomDesignPage,
  "/ai/": AiToolsComparedPage,
};
