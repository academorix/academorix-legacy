import { useIncidentAttachmentUrl } from "@academorix/api/react";
import { Image } from "expo-image";
import { Spinner } from "heroui-native";
import { ImageOff } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { useI18n } from "@/src/components/i18n/i18n";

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
  // The link that failed to draw: a re-signed link is a new link and gets its own try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = q.data !== undefined && failedUrl === q.data.url;
  // A square never stays empty: a spinner while the signed link loads (or waits for the
  // connection), then the picture, or a caption.
  const loading = !q.data && q.isPending && q.fetchStatus !== "idle";
  const unavailable = failed || (!q.data && !loading);
  return (
    <View className="size-24 items-center justify-center overflow-hidden rounded-md border border-border bg-surface-secondary">
      {q.data && !failed ? (
        <Image
          source={{ uri: q.data.url }}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
          cachePolicy="none"
          accessibilityLabel={t("mobile.safety.incident.photoA11y", { n })}
          onError={() => setFailedUrl(q.data?.url ?? null)}
        />
      ) : null}
      {loading ? (
        <View accessible accessibilityLabel={t("mobile.safety.state.photoLoading")}>
          <Spinner size="sm" />
        </View>
      ) : null}
      {unavailable ? (
        <View
          testID={`incident.photo.unavailable.${n}`}
          accessible
          accessibilityLabel={t("mobile.safety.state.photoUnavailable")}
          className="items-center gap-1 px-1"
        >
          <Icon as={ImageOff} size={18} color="muted" />
          <Text className="text-center font-body text-xs text-muted">
            {t("mobile.safety.state.photoUnavailable")}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
