import { usePickupPersonPhoto } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Image } from "expo-image";

import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The face photo of a person on a child's pickup list, for comparing at the gate. The server
 * signs it only for this session's coach / desk inside the duty window and logs the read; on
 * any refusal nothing is shown and the "Photo on file" pill stays the only signal. It does not sit
 * on a `MediaStage`: that loader keeps signed pictures in the disk cache, and this one never may.
 */
export function PickupPhoto({
  eventId,
  authorisationId,
  name,
  size = 160,
}: {
  eventId: Id<"event">;
  authorisationId: string;
  name: string;
  size?: number;
}) {
  const { t } = useI18n();
  const q = usePickupPersonPhoto(eventId, authorisationId);
  if (!q.data) return null;
  return (
    <Image
      source={{ uri: q.data.url }}
      style={{ width: size, height: size, borderRadius: 12, alignSelf: "center" }}
      contentFit="cover"
      // Special category data: the picture is never written to the disk or the memory cache.
      cachePolicy="none"
      testID="verify.pickupPhoto"
      accessibilityLabel={t("mobile.safety.verify.photoA11y", { name })}
    />
  );
}
