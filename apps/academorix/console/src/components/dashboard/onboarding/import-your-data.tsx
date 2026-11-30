import { ArrowUpFromLine } from "@gravity-ui/icons";
import { Link } from "react-router";

import { IMPORT_LINKS } from "@/components/platform/command-center/quick-links";
import { useCanOpen } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

/*
 * "Import your data" (backlog S2): one place that lists every import, for an academy moving from
 * a spreadsheet or another system. The imports themselves stay behind each list's Import button;
 * this only makes them findable. Shows the imports the caller may open; nothing when there are none.
 */
export function ImportYourData({ className }: { className?: string }) {
  const t = useT();
  const canOpen = useCanOpen();
  const links = IMPORT_LINKS.filter((l) => canOpen(l.href));
  if (!links.length) return null;
  return (
    <section
      aria-labelledby="import-your-data-title"
      className={className}
      data-testid="import-your-data"
    >
      <h3 className="flex items-center gap-2 font-semibold" id="import-your-data-title">
        <ArrowUpFromLine aria-hidden className="size-4 shrink-0 text-muted" />
        {t("console.onboarding.importData.title")}
      </h3>
      <p className="type-small mt-1 text-muted">{t("console.onboarding.importData.body")}</p>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {links.map((l) => (
          <li key={l.id}>
            <Link
              className="type-small rounded-control text-link underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
              to={l.href}
            >
              {t(l.titleKey)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
