import {
  ArrowRight,
  Box,
  CircleCheck,
  Clock,
  Comment,
  Key,
  Persons,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { useHandovers } from "@academorix/api/react";

import { EmptyState } from "@/components/platform/empty-state";
import { stableCodeOf } from "@/components/platform/errors";
import { StatusChip } from "@/components/platform/status";
import { useI18n } from "@/components/i18n/i18n";
import { useNow } from "@/hooks/use-now";

import { Panel } from "../ui";
import {
  HANDOVER_OFF_CODES,
  attentionChecks,
  noteLines,
  orderForToday,
  readState,
  startOfToday,
  type HandoverCheckKey,
} from "./handover-today-model";

/*
 * Handover notes today (ACA-1507; board console-recognition IdeaShiftHandover "Handover notes
 * today"): the shift handovers written since the start of today, for `workforce.view` holders (the
 * server narrows a branch manager to their venues). Each card: who handed over to whom, the place
 * and time, the note line by line and the checks that need attention, then read (by whom, when) or
 * waiting. Kept 90 days, never a child's health (the server refuses one). Shown only while the
 * academy has the `workforce.handover` flag on; the server's off answers show the off state.
 */

const CHECK_ICON: Record<HandoverCheckKey, typeof Key> = {
  keysReturned: Key,
  pickupsDone: Persons,
  issueReported: TriangleExclamation,
  equipmentBack: Box,
};

export function HandoverTodayWidget() {
  const { t, format } = useI18n();
  const now = useNow();
  const q = useHandovers({ box: "all", from: startOfToday(new Date(now)) });
  const title = t("console.home.workforce.handover.title");
  const description = t("console.home.workforce.handover.kept");

  if (q.isError && HANDOVER_OFF_CODES.includes(stableCodeOf(q.error) ?? ""))
    return (
      <Panel title={title}>
        <EmptyState
          className="py-6"
          title={t("console.home.workforce.handover.off.title")}
          why={t("console.home.workforce.handover.off.why")}
        />
      </Panel>
    );

  if (q.isError)
    return (
      <Panel title={title} description={description}>
        <EmptyState
          className="py-6"
          title={t("console.home.workforce.handover.failed")}
          why={t("console.home.workforce.handover.failedWhy")}
        />
      </Panel>
    );

  const items = orderForToday(q.data?.items ?? []);
  const checkWord: Record<HandoverCheckKey, string> = {
    keysReturned: t("console.home.workforce.handover.check.keysNotReturned"),
    pickupsDone: t("console.home.workforce.handover.check.pickupsNotDone"),
    issueReported: t("console.home.workforce.handover.check.issueReported"),
    equipmentBack: t("console.home.workforce.handover.check.equipmentNotBack"),
  };

  return (
    <Panel bodyClassName="pb-3" title={title} description={description}>
      {q.isPending ? (
        <p className="type-small m-0 text-muted" role="status">
          {t("console.home.workforce.handover.loading")}
        </p>
      ) : items.length === 0 ? (
        <EmptyState
          className="py-6"
          title={t("console.home.workforce.handover.empty.title")}
          why={t("console.home.workforce.handover.empty.why")}
        />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0" aria-label={title}>
          {items.map((h) => {
            const state = readState(h);
            const author = h.fromName ?? t("console.home.workforce.handover.someone");
            const to = h.toName ?? t("console.home.workforce.handover.nextShift");
            const place = h.venueName ?? t("console.home.workforce.handover.venue");
            return (
              <li
                key={h.id}
                className="rounded-surface border border-border bg-surface-secondary p-3"
                data-testid={`handover-today.${h.id}`}
              >
                <p className="type-body m-0 flex items-center gap-2 font-semibold text-foreground">
                  <span>{author}</span>
                  <ArrowRight aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
                  <span className="sr-only">{t("console.home.workforce.handover.to")}</span>
                  <span>{to}</span>
                </p>
                <p className="type-small m-0 text-muted">
                  {t("console.home.workforce.handover.placeTime", {
                    place,
                    time: format.time(h.createdAt),
                  })}
                </p>
                <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
                  {noteLines(h.note).map((line, i) => (
                    <li key={`n${i}`} className="type-small flex items-start gap-2 text-foreground">
                      <Comment aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                      <span>{line}</span>
                    </li>
                  ))}
                  {attentionChecks(h.checks).map((k) => {
                    const I = CHECK_ICON[k];
                    return (
                      <li
                        key={k}
                        className="type-small flex items-start gap-2 font-semibold text-foreground"
                      >
                        <I aria-hidden className="mt-0.5 size-4 shrink-0 text-warning-text" />
                        <span>{checkWord[k]}</span>
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-2">
                  {state === "read" ? (
                    <StatusChip
                      tone="success"
                      icon={CircleCheck}
                      label={
                        h.readAt
                          ? t("console.home.workforce.handover.readBy", {
                              name: to,
                              time: format.time(h.readAt),
                            })
                          : t("console.home.workforce.handover.read")
                      }
                    />
                  ) : (
                    <StatusChip
                      tone="warning"
                      icon={Clock}
                      label={
                        state === "waiting"
                          ? t("console.home.workforce.handover.waiting")
                          : t("console.home.workforce.handover.forNextShift")
                      }
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
