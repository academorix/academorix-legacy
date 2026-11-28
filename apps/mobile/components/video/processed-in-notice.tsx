import { processedAbroad, type VideoProcessedIn } from "@academorix/api";
import { Globe } from "lucide-react-native";

import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n";

/**
 * "Analysed on secure servers in the EU" (ADR 0073 EU GPU addendum; docs/standards/ui.md
 * "Processing location"): shown where video analysis results appear, on coach, family and athlete
 * screens alike, when the server says the result came from the GPU job in the EU (or its US
 * fallback). The place is the server's `processedIn`; this only draws it, never works it out itself.
 * Doha (where the video is stored) and the demo engine (null) draw nothing.
 *
 * The neutral info notice with the globe: a title and one line, icon and words (never colour
 * alone), read out as one polite status. It never meets the "Sample result" notice: a sample is
 * the demo engine's and has no processing place.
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
