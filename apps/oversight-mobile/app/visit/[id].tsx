import { useLocalSearchParams } from "expo-router";
import { CalendarX } from "lucide-react-native";

import { EmptyState } from "@/components/empty-state";
import { VisitRecord } from "@/components/records";
import { Loading } from "@/components/screen";
import { useDayVisits } from "@/lib/boards";
import { useI18n } from "@/lib/i18n";

/** A visit pushed as its own screen (a phone; a tablet shows it in the pane beside the list). */
export default function VisitScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { visits, query } = useDayVisits();
  if (query.isPending) return <Loading label={t("oversight.mobile.loading")} />;
  const item = visits.find((v) => v.id === id);
  if (!item)
    return (
      <EmptyState
        body={t("oversight.mobile.record.goneBody")}
        icon={CalendarX}
        title={t("oversight.mobile.record.goneTitle")}
      />
    );
  return <VisitRecord item={item} />;
}
