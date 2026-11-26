import { useLocalSearchParams } from "expo-router";
import { Building2 } from "lucide-react-native";

import { EmptyState } from "@/components/empty-state";
import { AcademyRecord } from "@/components/records";
import { Loading } from "@/components/screen";
import { useAcademyItems } from "@/lib/boards";
import { useI18n } from "@/lib/i18n";

/** An academy pushed as its own screen (a phone; a tablet shows it in the pane beside the list). */
export default function AcademyScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { items, query } = useAcademyItems();
  if (query.isPending) return <Loading label={t("oversight.mobile.loading")} />;
  const item = items.find((i) => i.id === id);
  if (!item)
    return (
      <EmptyState
        body={t("oversight.mobile.record.goneBody")}
        icon={Building2}
        title={t("oversight.mobile.record.goneTitle")}
      />
    );
  return <AcademyRecord item={item} />;
}
