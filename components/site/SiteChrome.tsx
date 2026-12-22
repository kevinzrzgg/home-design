"use client";

import { usePathname } from "next/navigation";
import { Brand, Footer, Header } from "../Layout";
import { AccountArea } from "../AccountArea";
import { uiStringsFor } from "../../lib/ui-strings";
import type { SiteConfig } from "../../lib/site-config";

/**
 * The shared header: the brand mark and name on the left, the nav links grouped
 * beside it (the current page marked with aria-current — the header knows the
 * path itself through usePathname, and a page that already knows its path can
 * pin it with the optional currentPath prop), the account area at the right end
 * of the same row. The kit folds the links into a drawer on a phone.
 */
export function SiteHeader({ config, currentPath }: { config: SiteConfig; currentPath?: string }) {
  const t = uiStringsFor(config.language);
  const pathname = usePathname();
  const path = currentPath ?? pathname ?? "";
  return (
    <Header
      brand={
        <Brand
          name={config.brandName}
          logo={config.brandLogo ? <img src={config.brandLogo} alt="" width={30} height={30} /> : undefined}
        />
      }
      links={config.nav.map((l) => (
        <a key={l.href} href={l.href} aria-current={path && l.href === path ? "page" : undefined}>
          {l.label}
        </a>
      ))}
      actions={
        <AccountArea
          layout="menu"
          pricingHref="/pricing/"
          labels={{
            signIn: t.accountSignIn,
            signOut: t.accountSignOut,
            manage: t.accountManage,
            upgrade: t.accountUpgrade,
            account: t.accountMenu,
            comingSoon: t.accountComingSoon,
          }}
        />
      }
      menuLabel={t.menu}
    />
  );
}

/**
 * The shared footer: the config's link groups (every top-level page is listed),
 * then the small print with the year, the brand and the note from the config.
 */
export function SiteFooter({ config }: { config: SiteConfig }) {
  return (
    <Footer smallprint={<span>© {new Date().getFullYear()} {config.brandName}. {config.footerNote}</span>}>
      {(config.footerGroups ?? []).map((g) => (
        <div key={g.title} className="ss-footer-col">
          <h3>{g.title}</h3>
          <ul>
            {g.links.map((l) => (
              <li key={l.href}>
                <a href={l.href}>{l.label}</a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Footer>
  );
}
