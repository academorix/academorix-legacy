import { processedAbroad, type VideoProcessedIn } from "@academorix/api";
import { MapPin } from "lucide-react-native";

import { Notice } from "@/src/components/ui/notice";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * "Analysed on secure servers in the EU" (ADR 0073 EU GPU addendum; apps/academorix/help/src/internal/standards/ui.md
 * "Processing location"): shown beside every video analysis output (match results and who is who,
 * the family summary, highlight reels, skills scores), on coach, family and athlete screens alike,
 * when the server says the result came from the GPU job in the EU (or its US fallback). The place is
 * the server's `processedIn` (or `processedAbroadOf` folding several); this only draws it, never
 * works it out itself. Doha (where the video is stored), the demo engine and a run that has not
 * succeeded (null) draw nothing.
 *
 * The neutral info notice with the map pin from the platform icon set (Lucide), then the place in
 * words: the title names the place and one line follows. Icon and words (never colour alone), never
 * a flag, and the place is never left to the icon. The notice is read out as one polite status (the
 * title, then the line), so the pin is decorative and never spoken; it is not flipped in RTL (it
 * points down, not along the line). Never the globe: ui.md "Processing location" reserves it (CTO
 * 30 Nov 2026). The same level as the "Sample result" notice; the two meet only on a reel the demo
 * engine cut from a real analysis.
 */
export function ProcessedInNotice({
  processedIn,
  className,
}: {
  /** The server's `processedIn`. */
  processedIn: VideoProcessedIn | undefined;
  className?: string;
}) {
  const { t } = useI18n();
  const place = processedAbroad(processedIn);
  if (!place) return null;
  return (
    <Notice
      tone="info"
      icon={MapPin}
      compact
      title={place === "eu" ? t("mobile.video.processedIn.eu") : t("mobile.video.processedIn.us")}
      testID="video.processedIn"
      className={className}
    >
      {t("mobile.video.processedIn.body")}
    </Notice>
  );
}
