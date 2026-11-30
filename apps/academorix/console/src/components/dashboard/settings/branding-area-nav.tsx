import { clsx } from "clsx";
import { Link, useLocation } from "react-router";

import { useCanOpen } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { settingsHref, settingsItem, useSettingsFlags } from "./registry";

/*
 * The one Branding area (backlog E14): how the academy looks in the console and app, in the
 * emails families and staff get, and on the public website. Three pages, one strip of links at
 * the top of each so they read as one place; the sidebar groups them under "Branding" too.
 */
const PAGES = ["branding", "email-branding", "website"] as const;
const LABEL_KEY = {
  branding: "console.settings.branding.area.branding",
  "email-branding": "console.settings.branding.area.email-branding",
  website: "console.settings.branding.area.website",
} as const;

export function BrandingAreaNav() {
  const t = useT();
  const { pathname } = useLocation();
  const canOpen = useCanOpen();
  const flagOn = useSettingsFlags();
  const items = PAGES.map((id) => settingsItem(id)).filter(
    (i): i is NonNullable<typeof i> => !!i && flagOn(i) && canOpen(settingsHref(i)),
  );
  if (items.length < 2) return null;
  return (
    <nav aria-label={t("console.settings.branding.area")}>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((i) => {
          const to = settingsHref(i);
          const active = pathname === to;
          return (
            <li key={i.id}>
              <Link
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "type-small inline-flex min-h-8 items-center rounded-full border px-3",
                  "focus-visible:outline-2 focus-visible:outline-focus",
                  active
                    ? "border-(--lit-edge) bg-accent-soft font-semibold! text-accent-soft-foreground"
                    : "border-separator text-muted hover:bg-surface-secondary",
                )}
                to={to}
              >
                {t(LABEL_KEY[i.id as (typeof PAGES)[number]])}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
