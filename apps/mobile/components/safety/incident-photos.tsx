import { useIncidentAttachmentUrl } from "@academorix/api/react";
import { Image } from "expo-image";
import { View } from "react-native";

import { useI18n } from "@/lib/i18n";

/** The photos on an incident report, each signed per read by safety (never cached). */
export function IncidentPhotos({
  incidentId,
  fileIds,
}: {
  incidentId: string;
  fileIds: readonly string[];
}) {
  if (!fileIds.length) return null;
  return (
    <View className="flex-row flex-wrap gap-2">
      {fileIds.map((id, n) => (
        <IncidentPhoto key={id} incidentId={incidentId} fileId={id} n={n + 1} />
      ))}
    </View>
  );
}

function IncidentPhoto({
  incidentId,
  fileId,
  n,
}: {
  incidentId: string;
  fileId: string;
  n: number;
}) {
  const { t } = useI18n();
  const q = useIncidentAttachmentUrl(incidentId, fileId);
  return (
    <View className="size-24 overflow-hidden rounded-md border border-border bg-surface-secondary">
      {q.data ? (
        <Image
          source={{ uri: q.data.url }}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
          cachePolicy="none"
          accessibilityLabel={t("mobile.safety.incident.photoA11y", { n })}
        />
      ) : null}
    </View>
  );
}
