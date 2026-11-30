import { processedAbroad, type VideoProcessedIn } from "@academorix/api";
import { Globe } from "@gravity-ui/icons";

import { Notice } from "@/components/platform/notice";
import { useT } from "@/components/i18n/i18n";

/*
 * "Analysed on secure servers in the EU" (ADR 0073 EU GPU addendum; apps/academorix/docs/src/internal/standards/ui.md "Processing
 * location"): the disclosure every console surface shows beside every video analysis output (match
 * review, highlight reels, skills scores, trial-day results), when the server says the result came
 * from the GPU job in the EU (or its US fallback). The place is the server's `processedIn` (or
 * `processedAbroadOf` folding several of them); this only draws it, and never works it out itself.
 * Doha (where the video is stored), the demo engine and a run that has not succeeded (null) draw
 * nothing.
 *
 * The neutral `Notice` (kind info) with the globe: a title and one line, words and an icon, never
 * colour alone; `role="status"`. The same level as the "Sample result" notice; the two meet only on
 * a reel the demo engine cut from a real analysis.
 */
export function ProcessedInNotice({
  processedIn,
  className,
}: {
  /** The server's `processedIn`. */
  processedIn: VideoProcessedIn | undefined;
  className?: string;
}) {
  const t = useT();
  const place = processedAbroad(processedIn);
  if (!place) return null;
  return (
    <Notice
      className={className}
      data-testid="video.processedIn"
      icon={Globe}
      kind="info"
      title={place === "eu" ? t("console.video.processedIn.eu") : t("console.video.processedIn.us")}
    >
      {t("console.video.processedIn.body")}
    </Notice>
  );
}
