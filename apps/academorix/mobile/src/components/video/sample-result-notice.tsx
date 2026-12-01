import { FlaskConical } from "lucide-react-native";

import { Notice } from "@/src/components/ui/notice";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * "Sample result" (vision engine G-15; apps/academorix/help/src/internal/standards/ui.md "Sample results"): shown over video
 * analysis output the server marked `sample` (made by the demo engine, not from the academy's
 * video), on coach, family and athlete screens alike. The marker is the server's answer; this
 * only draws it, so fixed demo numbers are never passed off as real ones.
 *
 * The neutral info notice with the flask the sandbox uses for test data: a title and one line,
 * icon and words (never colour alone), read out as one polite status. Nothing renders when
 * `sample` is false.
 */
export function SampleResultNotice({
  sample,
  className,
}: {
  /** The server's `sample` (or `anySampleResult` over a list). */
  sample: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  if (!sample) return null;
  return (
    <Notice
      tone="info"
      icon={FlaskConical}
      compact
      title={t("mobile.video.sampleResult.title")}
      testID="video.sampleResult"
      className={className}
    >
      {t("mobile.video.sampleResult.body")}
    </Notice>
  );
}
