"use client";

// The owner's analytics tags (lib/site-config.json → analyticsTags, kept
// current by Shipsite), loaded on the production build only. This component
// renders nothing: in a single useEffect it reads the tags and appends each
// vendor's script to document.head with the vendor's bootstrap written as
// ordinary code, never as script text. Preview builds (and QA's dev probes)
// stay clean of third-party requests.
//
// Every address named here is one of the sanctioned analytics endpoints in
// scripts/csp-script-hosts.mjs (worker.mjs's withMeasurementHosts puts their
// hosts and reporting endpoints in the header's script-src and connect-src).

import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";

type AnalyticsTagsConfig = {
  ga4?: string | null;
  clarity?: string | null;
  gtm?: string | null;
  cloudflare?: string | null;
  plausible?: { src?: string; domain?: string } | null;
};

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    clarity?: ((...args: unknown[]) => void) & { q?: unknown[] };
  }
}

function scriptAlreadyLoaded(src: string): boolean {
  return document.head.querySelector(`script[src="${src}"]`) !== null;
}

function appendScript(src: string, attrs?: Record<string, string>): void {
  if (scriptAlreadyLoaded(src)) return;
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attrs ?? {})) {
    script.setAttribute(name, value);
  }
  document.head.appendChild(script);
}

export function AnalyticsTags() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = siteConfig.analyticsTags as AnalyticsTagsConfig | null | undefined;
    if (!tags) return;

    // GA4: the gtag bootstrap, then the loader for the property's id.
    const ga4 = typeof tags.ga4 === "string" ? tags.ga4.trim() : "";
    if (ga4) {
      window.dataLayer = window.dataLayer || [];
      // gtag.js reads an arguments object out of the dataLayer, not an array.
      window.gtag = function () {
        (window.dataLayer as unknown[]).push(arguments);
      };
      window.gtag("js", new Date());
      window.gtag("config", ga4);
      appendScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4)}`);
    }

    // Microsoft Clarity.
    const clarity = typeof tags.clarity === "string" ? tags.clarity.trim() : "";
    if (clarity) {
      // clarity.js also consumes an arguments object from the q queue.
      window.clarity =
        window.clarity ||
        function () {
          const fn = window.clarity as ((...args: unknown[]) => void) & { q?: unknown[] };
          fn.q = fn.q || [];
          fn.q.push(arguments);
        };
      appendScript(`https://www.clarity.ms/tag/${encodeURIComponent(clarity)}`);
    }

    // Google Tag Manager.
    const gtm = typeof tags.gtm === "string" ? tags.gtm.trim() : "";
    if (gtm) {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      appendScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtm)}`);
    }

    // Cloudflare Web Analytics: the beacon carries its token in data-cf-beacon.
    const cloudflare = typeof tags.cloudflare === "string" ? tags.cloudflare.trim() : "";
    if (cloudflare) {
      appendScript("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: cloudflare }),
      });
    }

    // Plausible: its src is read from the config, never written here; only a
    // valid https address is loaded.
    const plausibleSrc = typeof tags.plausible?.src === "string" ? tags.plausible.src.trim() : "";
    if (plausibleSrc) {
      try {
        if (new URL(plausibleSrc).protocol !== "https:") return;
      } catch {
        return;
      }
      const domain = typeof tags.plausible?.domain === "string" ? tags.plausible.domain.trim() : "";
      appendScript(plausibleSrc, domain ? { "data-domain": domain } : undefined);
    }
  }, []);

  return null;
}
