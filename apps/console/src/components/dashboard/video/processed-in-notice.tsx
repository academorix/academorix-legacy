import { processedAbroad, type VideoProcessedIn } from "@academorix/api";
import { Globe } from "@gravity-ui/icons";

import { Notice } from "@/components/platform/notice";
import { useT } from "@/lib/i18n";

/*
 * "Analysed on secure servers in the EU" (ADR 0073 EU GPU addendum; docs/standards/ui.md "Processing
 * location"): the disclosure every console surface shows where video analysis results or the
 * analysis itself appear, when the server says the result came from the GPU job in the EU (or its
 * US fallback). The place is the server's `processedIn`; this only draws it, and never works it out
 * itself. Doha (where the video is stored) and the demo engine (null) draw nothing.
 *
 * The neutral `Notice` (kind info) with the globe: a title and one line, words and an icon, never
 * colour alone; `role="status"`. The same level as the "Sample result" notice, which it never meets:
 * a sample is the demo engine's and has no processing place.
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
