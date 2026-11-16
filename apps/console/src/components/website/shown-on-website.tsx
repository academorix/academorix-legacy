import type { SiteReferenceKind, SiteReferences } from "@academorix/api";
import { useApi, useFlag, websiteKeys } from "@academorix/api/react";
import { Globe } from "@gravity-ui/icons";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";

import { StatusChip } from "@/components/platform";
import { useI18n, useT } from "@/lib/i18n";

/*
 * "Shown on the website" (plan sites-builder-2026-11-12 §3, review F1; canvas EditorLiveSection
 * "The team page in the console"): on the team, trial and branch screens, a chip when the
 * academy's PUBLISHED website names that record, so staff know a change here changes the public
 * site. With `where`, the line under it says how and where: As "Boys football, U10" on Home and
 * Programmes, a link to the Website editor. Marketing answers which records (only those this person may read), with the public
 * label and the pages per record; nothing is asked, and nothing shows, while `sites.builder` is
 * off. The read shares `useSiteReferences`' cache entry (same key), only the selection differs.
 * Its words stay in the main catalogue (this chip shows on screens outside the editor).
 */

type Ref = SiteReferences["refs"][number];

export function ShownOnWebsite({
  kind,
  id,
  className,
  where,
}: {
  kind: SiteReferenceKind;
  id: string;
  /** Spacing where it sits (it renders nothing at all when the record isn't on the site). */
  className?: string;
  /** Also say how the site names it and on which pages (a record's own page, not a list row). */
  where?: boolean;
}) {
  const t = useT();
  const { locale } = useI18n();
  const api = useApi();
  const on = useFlag("sites.builder");
  const q = useQuery({
    queryKey: websiteKeys.references(kind),
    queryFn: () => api.siteReferences(kind),
    select: (r: SiteReferences): Ref | null =>
      r.refs?.find((x) => x.id === id) ??
      (r.ids.includes(id) ? { id, label: null, pages: [] } : null),
    enabled: on,
    staleTime: 60_000,
  });
  const ref = q.data;
  if (!ref) return null;
  const pages = ref.pages.map((p) => p.title || p.path);
  const list = pages.length
    ? new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(pages)
    : null;
  const line =
    where && list
      ? ref.label
        ? t("console.siteReferences.as", { label: ref.label, pages: list })
        : t("console.siteReferences.on", { pages: list })
      : null;
  return (
    <span
      className={`inline-flex flex-col items-start gap-1 ${className ?? ""}`}
      data-testid="shown-on-website"
    >
      <StatusChip icon={Globe} label={t("console.website.shownOnWebsite")} tone="accent" />
      {line ? (
        <Link
          className="type-caption font-medium! text-link underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          to="/website"
        >
          {line}
        </Link>
      ) : null}
    </span>
  );
}
