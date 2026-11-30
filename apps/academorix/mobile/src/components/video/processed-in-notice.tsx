import { processedAbroad, type VideoProcessedIn } from "@academorix/api";
import { Globe } from "lucide-react-native";

import { Notice } from "@/src/components/ui/notice";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * "Analysed on secure servers in the EU" (ADR 0073 EU GPU addendum; apps/academorix/docs/src/internal/standards/ui.md
 * "Processing location"): shown beside every video analysis output (match results and who is who,
 * the family summary, highlight reels, skills scores), on coach, family and athlete screens alike,
 * when the server says the result came from the GPU job in the EU (or its US fallback). The place is
 * the server's `processedIn` (or `processedAbroadOf` folding several); this only draws it, never
 * works it out itself. Doha (where the video is stored), the demo engine and a run that has not
 * succeeded (null) draw nothing.
 *
 * The neutral info notice with the globe: a title and one line, icon and words (never colour
 * alone), read out as one polite status. The same level as the "Sample result" notice; the two
 * meet only on a reel the demo engine cut from a real analysis.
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
      icon={Globe}
      compact
      title={place === "eu" ? t("mobile.video.processedIn.eu") : t("mobile.video.processedIn.us")}
      testID="video.processedIn"
      className={className}
    >
      {t("mobile.video.processedIn.body")}
    </Notice>
  );
}
