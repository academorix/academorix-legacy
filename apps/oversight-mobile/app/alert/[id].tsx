import { useLocalSearchParams } from "expo-router";
import { BellOff } from "lucide-react-native";

import { AlertRecord } from "@/components/alert-record";
import { EmptyState } from "@/components/empty-state";
import { Loading } from "@/components/screen";
import { useOpenAlerts } from "@/lib/boards";
import { useI18n } from "@/lib/i18n";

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
