// The selling funnel's one delegate. Reports paywall_shown and cta_click from the
// data-shipsite-paywall / data-shipsite-cta marks; the first install on a page wins.
export const eventAliases = {};

/** The one funnel watcher per page: the first install wins, later installs are no-ops. */
export function installShipsiteFunnel(track, mayReport) {
  if (typeof window === "undefined") return null;
  const w = window;
  if (w.__shipsiteFunnel) return w.__shipsiteFunnel;
  const allowed = () => !mayReport || mayReport();
  const paywallSeen = new WeakSet();
  function report(name, el) {
    if (!allowed()) return;
    const props = {};
    for (const attr of el.getAttributeNames()) {
      if (attr.startsWith("data-shipsite-")) {
        const key = attr.slice("data-shipsite-".length);
        if (key !== "paywall" && key !== "cta") props[key] = el.getAttribute(attr) ?? "";
      }
    }
    track(name, props);
  }
  function scanPaywalls(root) {
    (root.querySelectorAll ? root.querySelectorAll("[data-shipsite-paywall]") : []).forEach((el) => {
      if (paywallSeen.has(el)) return;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        paywallSeen.add(el);
        report("paywall_shown", el);
      }
    });
  }
  document.addEventListener("click", (event) => {
    const el = event.target instanceof Element ? event.target.closest("[data-shipsite-cta]") : null;
    if (el) report("cta_click", el);
  }, true);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (node instanceof Element) scanPaywalls(node);
      });
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  scanPaywalls(document);
  if (document.readyState !== "complete") {
    window.addEventListener("load", () => scanPaywalls(document), { once: true });
  }
  w.__shipsiteFunnel = observer;
  return observer;
}
