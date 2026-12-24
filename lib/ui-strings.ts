// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.

/** Every string the site's code uses, in the primary language. */
const primary = {
  // Chrome
  skipToContent: "Skip to content",
  menu: "Menu",
  accountSignIn: "Sign in",
  accountSignOut: "Sign out",
  accountManage: "Manage subscription",
  accountUpgrade: "Upgrade",
  accountComingSoon: "Sign-in coming soon",
  accountMenu: "Account",
  accountPlan: "Plan",
  // The pricing page
  billingLegend: "Billing period",
  periodMonthly: "Monthly",
  periodYearly: "Yearly",
  planRec: "Recommended",
  billingSave: "save 17%",
  plansChecked: "Prices checked",
  checkoutUnavailable: "Checkout is temporarily unavailable. The free tool keeps working, and you can try again later.",
  checkoutPaid: "Payment received — your plan is on this account. Its cloud renders unlock when cloud renders launch.",
  checkoutLaunchNote: "Paid cloud renders are not open yet — the paid plans become purchasable when cloud renders launch, and the free on-device preview runs today.",
  planLaunchNotice: "This plan is not purchasable yet — it opens when cloud renders launch. Join the waitlist and we will email you the day checkout opens.",
  planLaunchLink: "Join the waitlist",
  // Inner pages
  aboutAsideLabel: "Try the tool",
  aboutAsideTitle: "Try it on your room",
  aboutAsideLink: "Open the style preview",
  aboutAsideHint: "Free, no sign-up — the photo never leaves your device.",
  contactGuidesLabel: "More about writing to us",
  // The room restyler
  toolLabel: "Local style preview",
  fileLabel: "Your room photo",
  dropHint: "Drop a photo of your room, or choose one — JPG, PNG or WebP",
  choose: "Choose file",
  styleLabel: "Style",
  styleWarmModern: "Warm Modern",
  styleMinimalist: "Minimalist",
  styleScandinavian: "Scandinavian",
  styleIndustrial: "Industrial",
  primaryAdd: "Add a room photo",
  primaryReady: "Apply style preview",
  primaryWorking: "Applying…",
  privacy: "Free, no sign-up. Your photo never leaves your device.",
  resultEmpty: "Your before-and-after appears here — your own photo with the local style preview applied on this device.",
  working: "Applying the {style} preview on this device…",
  progress: "Restyle progress",
  before: "Before",
  after: "After",
  compareAria: "Drag or arrow to compare the before and after",
  styledAria: "After — the same photo with the {style} preview applied",
  resultCap: "{style} local style preview — before and after",
  download: "Download comparison",
  offerTitle: "Coming soon: this look in HD",
  offerBullet1: "10 HD cloud renders for $3.99 — available when cloud renders launch, pay once, no subscription",
  offerBullet2: "Credits never expire; use them whenever you like",
  offerBullet3: "The cloud render will rebuild walls, furniture and decor once cloud renders launch",
  offerWorkaround: "The free comparison stays yours — download it any time, no watermark.",
  offerCompare: "Pro renews at $7 a month or $70 a year if you render often",
  offerWaitTitle: "While this runs — the HD cloud option, coming soon",
  offerWaitBullet: "The credit pack adds 10 HD cloud renders for $3.99, once — they rebuild walls, furniture and decor when cloud renders launch",
  portalSignin: "The billing portal opens once you are signed in. Sign in with the account you paid with, then use the Manage or cancel a subscription link on the pricing page.",
  portalUnavailable: "The billing portal is not reachable right now. Try again in a few minutes, or write to us through the contact page if it keeps failing.",
  paidBefore: "Want the full redesign in HD? ",
  paidLink: "Pro adds cloud renders at launch.",
  errFormat: "That file isn’t a photo we can read — use a JPG, PNG or WebP image.",
  errTooLarge: "That photo is over {limit}. Pick a smaller one and try again.",
  errDecode: "We couldn’t read that photo. Try another JPG, PNG or WebP image.",
  tryAnother: "Choose another photo",
  retry: "Start over",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
