import { useFlag, useVideoMatches } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { Check, Clock, TriangleAlert } from "lucide-react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

/*
 * The coach's way into a match's video analysis (the results screen `match/[fixtureId]/video-results`
 * was registered but nothing linked to it). One quiet row, shown on a fixture a coach manages, in the
 * state the analysis is in: ready to review (the one that matters: pressable, with how many numbers
 * wait to be confirmed), still analysing, did not finish, or approved. Nothing shows when the video
 * analysis is off or the match has none. The flags are the results screen's own, and the read is the
 * same `useVideoMatches`; nothing is computed here. An optional block: no skeleton and no error panel.
 * The phone cannot tell the coach by push when an analysis finishes: the notification kind does not
 * exist on the server yet (see cbc6fc6270:docs/plans/mobile-server-gaps-2026-11-17.md).
 */
export function VideoReviewEntry({ fixtureId }: { fixtureId: Id<"fixture"> }) {
  const { t } = useI18n();
  const videoOn = useFlag("video.analysis") === true;
  const statsOn = useFlag("video.analysis.playerStats") === true;
  const momentOn = useFlag("video.studioMoment") === true;
  const on = videoOn && (statsOn || momentOn);
  const matches = useVideoMatches(fixtureId, on);
  const m = matches.data?.[0];
  if (!on || !m) return null;

  const open = () =>
    router.push({ pathname: "/match/[fixtureId]/video-results", params: { fixtureId } });
  const programme = programmeOf(m.sportKey);

  if (m.status === "review" || m.status === "approved") {
    const ready = m.status === "review";
    const toConfirm = m.counts.toConfirm;
    // The board's list row: "Ready for your review", "New, N to confirm" and a Review action.
    const subtitle = ready
      ? toConfirm > 0
        ? t("mobile.video.entry.toConfirm", { count: toConfirm })
        : t("mobile.video.entry.readyBody")
      : t("mobile.video.entry.approvedBody");
    return (
      <StripeRow
        testID="match.video.entry"
        programme={programme}
        title={t(ready ? "mobile.video.entry.readyTitle" : "mobile.video.entry.approvedTitle")}
        subtitle={subtitle}
        subtitleLines={2}
        onPress={open}
        accessibilityLabel={`${t(
          ready ? "mobile.video.entry.readyTitle" : "mobile.video.entry.approvedTitle",
        )}. ${subtitle}`}
        leading={<Icon as={Check} size={20} color={ready ? "accent" : "success"} />}
        trailing={
          ready ? <Pill rowHeight tone="accent" label={t("mobile.video.entry.review")} /> : null
        }
      />
    );
  }
  if (m.status === "processing" && m.waitingForCapacity === true) {
    // Queued with no video worker yet (ACA-3996): an honest wait, never an error or an ETA.
    return (
      <StripeRow
        testID="match.video.entry"
        programme={programme}
        title={t("mobile.video.entry.waitingTitle")}
        subtitle={t("mobile.video.entry.waitingBody")}
        subtitleLines={2}
        accessibilityLabel={`${t("mobile.video.entry.waitingTitle")}. ${t(
          "mobile.video.entry.waitingBody",
        )}`}
        leading={<Icon as={Clock} size={20} color="muted" />}
      />
    );
  }
  if (m.status === "processing") {
    return (
      <StripeRow
        testID="match.video.entry"
        programme={programme}
        title={t("mobile.video.entry.processingTitle")}
        subtitle={t("mobile.video.entry.processingBody")}
        subtitleLines={2}
        leading={<Icon as={Clock} size={20} color="muted" />}
      />
    );
  }
  if (m.status === "failed") {
    return (
      <StripeRow
        testID="match.video.entry"
        programme={programme}
        title={t("mobile.video.entry.failedTitle")}
        subtitle={t("mobile.video.entry.failedBody")}
        subtitleLines={2}
        leading={<Icon as={TriangleAlert} size={20} color="warning" />}
      />
    );
  }
  return null;
}
