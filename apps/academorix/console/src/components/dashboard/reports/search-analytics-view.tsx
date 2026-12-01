import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";

/*
 * Search analytics: the academy site's and the console's search terms, counts, and terms that
 * found nothing. Counts only, never who searched. No read carries this yet (OWED: a first-party
 * analytics endpoint of term counts), so the view says so rather than show a number.
 */
export function SearchAnalytics() {
  const t = useT();
  return (
    <EmptyState
      title={t("console.search.analytics.notCollected")}
      why={t("console.search.analytics.notCollectedHint")}
    />
  );
}
