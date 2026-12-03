import { useLocalSearchParams } from "expo-router";
import { BellOff } from "lucide-react-native";

import { AlertRecord } from "@/src/components/alert-record/alert-record";
import { EmptyState } from "@/src/components/empty-state/empty-state";
import { Loading } from "@/src/components/screen/screen";
import { useOpenAlerts } from "@/src/functions/boards.function";
import { useI18n } from "@/src/components/i18n/i18n";

/** An alert pushed as its own screen (a phone; a tablet shows it in the pane beside the list). */
export default function AlertScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useOpenAlerts();
  if (query.isPending) return <Loading label={t("oversight.mobile.loading")} />;
  const alert = query.data?.items.find((a) => a.id === id);
  if (!alert)
    return (
      <EmptyState
        body={t("oversight.mobile.alerts.goneBody")}
        icon={BellOff}
        title={t("oversight.mobile.alerts.goneTitle")}
      />
    );
  return <AlertRecord alert={alert} />;
}
