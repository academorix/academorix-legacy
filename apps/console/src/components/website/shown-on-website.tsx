import type { SiteReferenceKind } from "@academorix/api";
import { useSiteReferences } from "@academorix/api/react";
import { Globe } from "@gravity-ui/icons";

import { StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

/*
 * "Shown on the website" (plan sites-builder-2026-11-12 §3, review F1): on the team, trial and
 * branch screens, a chip when the academy's PUBLISHED website names that record, so staff know a
 * change here changes the public site. Marketing answers which records (only those this person
 * may read); nothing is asked, and nothing shows, while `sites.builder` is off.
 */
export function ShownOnWebsite({
  kind,
  id,
  className,
}: {
  kind: SiteReferenceKind;
  id: string;
  /** Spacing where it sits (it renders nothing at all when the record isn't on the site). */
  className?: string;
}) {
  const t = useT();
  const q = useSiteReferences(kind);
  if (!q.data?.has(id)) return null;
  return (
    <span className={`inline-flex ${className ?? ""}`} data-testid="shown-on-website">
      <StatusChip icon={Globe} label={t("console.website.shownOnWebsite")} tone="accent" />
    </span>
  );
}
