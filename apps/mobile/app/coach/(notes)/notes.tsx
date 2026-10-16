import { Empty } from "@/components/ui/empty";
import { useI18n } from "@/lib/i18n";

/** Coach Notes — observations on athletes and sessions. No read model yet (see REMAINING-TASKS.md). */
export default function CoachNotes() {
  const { t } = useI18n();
  return (
    <Empty
      illustration="team-pennant"
      title={t("mobile.coach.notes.emptyTitle")}
      description={t("mobile.coach.notes.emptyBody")}
    />
  );
}
