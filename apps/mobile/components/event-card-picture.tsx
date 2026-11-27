import type { EventDetail } from "@academorix/api";

import { MediaStage } from "@/components/ui/media-stage";
import { useI18n } from "@/lib/i18n";
import { programmeOf } from "@/lib/programme";

/**
 * A session's picture (ACA-706, FA-12e): the poster an academy adds to an open day, a gala or a
 * match. Shown only once the server has signed its checked, EXIF-free copy; nothing while it is
 * still being checked or when the session has none. The URL is used as the server returned it,
 * never stored.
 */
export function EventPicture({ detail }: { detail: EventDetail }) {
  const { t } = useI18n();
  const url = detail.picture?.url ?? null;
  if (!url) return null;
  return (
    <MediaStage
      testID="event.picture"
      ratio="16:9"
      rounded
      label={t("mobile.event.detail.picture", { name: detail.event.title })}
      uri={url}
      programme={programmeOf(detail.event.sportKey)}
    />
  );
}
