import { processedAbroad, type VideoProcessedIn } from "@academorix/api";
import { MapPin } from "@gravity-ui/icons";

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
 * The neutral `Notice` (kind info) with the map pin from the platform icon set (Gravity), then the
 * place in words: the title names the place and one line follows. Words and an icon, never colour
 * alone, never a flag, and the place is never left to the icon; `Notice` draws the pin decorative
 * (`aria-hidden`) and it is not flipped in RTL (it points down, not along the line). Never the
 * globe: ui.md "Processing location" reserves it (CTO 30 Nov 2026). `role="status"`. The same
 * level as the "Sample result" notice; the two meet only on a reel the demo engine cut from a real
 * analysis.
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
      icon={MapPin}
      kind="info"
      title={place === "eu" ? t("console.video.processedIn.eu") : t("console.video.processedIn.us")}
    >
      {t("console.video.processedIn.body")}
    </Notice>
  );
}
