import type { EventDetail } from "@academorix/api";

import { MediaStage } from "@/src/components/ui/media-stage";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * A session's picture (ACA-706, FA-12e): the poster an academy adds to an open day, a gala or a
 * match, else the photo of the venue the session is held at. Shown only once the server has signed
 * its checked, EXIF-free copy; nothing while it is still being checked or when there is none. The
 * URL is used as the server returned it, never stored.
 */
export function EventPicture({ detail }: { detail: EventDetail }) {
  const { t } = useI18n();
  const own = detail.picture?.url ?? null;
  const venue = own ? null : (detail.venuePicture ?? null);
  const url = own ?? venue?.url ?? null;
  if (!url) return null;
  return (
    <MediaStage
      testID={own ? "event.picture" : "event.venuePicture"}
      ratio="16:9"
      rounded
      label={
        own || !venue
          ? t("mobile.event.detail.picture", { name: detail.event.title })
          : t("mobile.event.detail.venuePicture", { name: venue.venueName })
      }
      uri={url}
      programme={programmeOf(detail.event.sportKey)}
    />
  );
}
