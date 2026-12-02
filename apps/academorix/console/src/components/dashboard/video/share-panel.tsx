import { isApiError, type VideoMatchView } from "@academorix/api";
import { useApproveMatch } from "@academorix/api/react";
import { CircleCheck } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { formatNumber } from "../format";
import { Panel } from "../ui";

/*
 * "Review and share": the coach shares a match's numbers with families. Only confirmed players and
 * numbers at or above the match's confidence floor are shared, and a family sees only its own child
 * (the server decides both; this only asks). The one Volt action of the page while the match waits
 * for review. A sample result is shared labelled and never added to progress.
 */
const pct = (n: number) => formatNumber(n, { style: "percent", maximumFractionDigits: 0 });

export function SharePanel({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const approve = useApproveMatch();
  const share = async () => {
    try {
      const done = await approve.mutateAsync({ id: m.id });
      notify.success(done.sample ? t("console.video.sharedSample") : t("console.video.shared"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.shareFailed"));
    }
  };
  return (
    <Panel
      action={
        m.status === "approved" ? (
          <Chip color="success" size="sm" variant="soft">
            <CircleCheck aria-hidden className="size-3.5" />
            <Chip.Label>{t("console.video.approvedChip")}</Chip.Label>
          </Chip>
        ) : (
          <Button isPending={approve.isPending} variant="primary" onPress={() => void share()}>
            {t("console.video.reviewAndShare")}
          </Button>
        )
      }
      description={t("console.video.shareHelp", { threshold: pct(m.confidenceThreshold) })}
      title={t("console.video.shareTitle")}
    >
      <p className="type-small text-muted">{t("console.video.shareBody")}</p>
      {m.sample ? (
        <p className="type-small mt-2 text-muted" data-testid="video.sampleNotOnProgress">
          {t("console.video.sampleNotOnProgress")}
        </p>
      ) : null}
    </Panel>
  );
}
