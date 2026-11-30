import { HeroPoster } from "@/src/components/ui/hero-poster";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The Athletes tab's poster (kit: hero poster, board MobileStaffToday frame 7): how many athletes
 * the lookup finds, over the filter that is on. The number is the server's `total` for the
 * caller's grants and scope; the search box and the filter below it are the actions, so the poster
 * has none. Academy-wide, so the tone is the accent.
 */
export function AthletesPoster({
  total,
  documents,
  searching,
}: {
  total: number;
  /** The "documents to renew" filter is on. */
  documents: boolean;
  /** A search is typed: the count is of matches. */
  searching: boolean;
}) {
  const { t } = useI18n();
  return (
    <HeroPoster
      testID="staffAthletes.poster"
      eyebrow={
        documents
          ? t("mobile.staff.athletes.filterDocuments")
          : searching
            ? t("mobile.staff.athletes.poster.matches")
            : t("mobile.staff.athletes.filterAll")
      }
      title={t("mobile.staff.athletes.poster.title", { count: total })}
    />
  );
}
