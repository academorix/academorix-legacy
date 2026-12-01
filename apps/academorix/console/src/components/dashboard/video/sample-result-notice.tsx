import { Flask } from "@gravity-ui/icons";

import { Notice } from "@/components/platform/notice";
import { useT } from "@/components/i18n/i18n";

/*
 * "Sample result" (vision engine G-15; apps/academorix/help/src/internal/standards/ui.md "Sample results"): the notice every
 * console surface shows over video analysis output the server marked `sample` (made by the demo
 * engine, not from the academy's video). The marker is the server's answer; this only draws it,
 * so a production academy whose flags point at the demo engine never sees its fixed numbers
 * passed off as real ones.
 *
 * The neutral `Notice` (kind info) with the flask the sandbox uses for test data: a title and one
 * line, words and an icon, never colour alone; `role="status"`. Placed as a page notice (under
 * the page head) when the whole page is one result, or a section notice (first in the card) when
 * a page lists several. Nothing renders when `sample` is false.
 */
export function SampleResultNotice({
  sample,
  className,
}: {
  /** The server's `sample` (or `anySampleResult` over a list). */
  sample: boolean;
  className?: string;
}) {
  const t = useT();
  if (!sample) return null;
  return (
    <Notice
      className={className}
      data-testid="video.sampleResult"
      icon={Flask}
      kind="info"
      title={t("console.video.sampleResult.title")}
    >
      {t("console.video.sampleResult.body")}
    </Notice>
  );
}
