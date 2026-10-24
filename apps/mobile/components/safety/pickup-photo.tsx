import { usePickupPersonPhoto } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Image } from "expo-image";

import { useI18n } from "@/lib/i18n";

/**
 * The face photo of a person on a child's pickup list, for comparing at the gate. The server
 * signs it only for this session's coach / desk inside the duty window and logs the read; on
 * any refusal nothing is shown and the "Photo on file" pill stays the only signal.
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
      style={{ width: size, height: size, borderRadius: 8, alignSelf: "center" }}
      contentFit="cover"
      cachePolicy="none"
      accessibilityLabel={t("mobile.safety.verify.photoA11y", { name })}
    />
  );
}
