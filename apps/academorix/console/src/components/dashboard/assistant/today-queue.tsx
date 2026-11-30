import {
  useAssistantAvailability,
  useAssistantWorkflows,
  useMyAssistantJobs,
} from "@academorix/api/react";
import { ScrollShadow, buttonVariants } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { LifecycleChip } from "@/components/platform";
import { AiMark } from "@/components/platform/ai-mark";
import { ErrorState } from "@/components/platform/error-state";
import { BOOT_WAIT_MS } from "@/functions/boot/boot-wait.function";
import { useT } from "@/components/i18n/i18n";

import { formatDate } from "../format";
import { Panel, SkeletonBlock } from "../ui";
import {
  TODAY_BODY_HEIGHT,
  decideToday,
  todayBootSettled,
  todaySlotView,
  todayState,
  type TodayBrief,
  type TodayDecision,
  type TodayGroup,
  type TodaySlotView,
  type TodayState,
} from "./today-model";

/*
 * Home "Today" (R1-104): what the Assistant has prepared for the signed-in person TODAY. It reads
 * only the person's OWN workflow runs (`myAssistantJobs`) and the server's per-workflow `available`,
 * and only while the server says AI is on for them. Today's morning brief shows once, as the "Your
 * brief" line; the other runs started today are grouped by their real kind (attendance, reports,
 * money, marketing). Earlier runs are not "Today": they stay in Activity, Jobs. The "Open" action is
 * the link the server gives for the run (the result in the person's inbox, where the existing
 * approval flow lives). It writes nothing.
 *
 * No layout shift (CTO 27 Nov): the role home waits for the reads the card's presence depends on
 * (`useTodayBootSettled`, inside the home's boot wait of at most `TODAY_BOOT_WAIT_MS`), so the
 * card's first paint is its final shape: nothing when nothing waits today, the card when something
 * does. Presence, and the brief it covers for Needs you, are decided once (`decideToday`) and kept:
 * a painted card never collapses, an absent one never pops in, and Needs you never changes rows
 * because of it. Every painted state (loading after the wait ran out, ready, nothing today, failed)
 * is the same panel with a body of one fixed height (`TODAY_BODY_HEIGHT`); whatever is longer
 * (more rows, a long error or translation, a phone's width) scrolls inside it.
 */

/** The longest the role home holds its body for the reads that decide its shape before painting anyway. */
export const TODAY_BOOT_WAIT_MS = BOOT_WAIT_MS;

/** The Today reads, as of `now` (ms). `enabled` false leaves all three idle. */
export function useTodayState(
  now: number,
  enabled = true,
): { state: TodayState; error: unknown; retry(): void } {
  const availability = useAssistantAvailability(enabled);
  const on = enabled && availability.data?.available === true;
  const workflows = useAssistantWorkflows(on);
  const jobs = useMyAssistantJobs(on);
  const kinds = useMemo(
    () => new Set((workflows.data?.workflows ?? []).filter((w) => w.available).map((w) => w.kind)),
    [workflows.data],
  );
  const state = useMemo(
    () =>
      todayState(
        {
          availability: {
            settled: availability.status !== "pending",
            available: availability.data?.available === true,
          },
          workflows: { settled: workflows.status !== "pending", kinds },
          jobs: {
            settled: jobs.status !== "pending",
            failed: jobs.status === "error" && !jobs.data,
            list: jobs.data?.jobs ?? [],
          },
        },
        new Date(now),
      ),
    [availability.status, availability.data, workflows.status, kinds, jobs.status, jobs.data, now],
  );
  return { state, error: jobs.error, retry: () => void jobs.refetch() };
}

/**
 * Whether the Today reads the card's presence depends on have answered (a failed read has answered
 * too). The role home's boot (`useHomeBoot`) waits for this, at most `TODAY_BOOT_WAIT_MS`.
 * `enabled` false (no band on this page) leaves the reads idle and is answered at once.
 */
export function useTodayBootSettled(enabled: boolean, now: number): boolean {
  const { state } = useTodayState(now, enabled);
  return !enabled || todayBootSettled(state);
}

export interface TodaySlotValue {
  view: TodaySlotView;
  state: TodayState;
  /** The runs read's failure, for the error body. */
  error: unknown;
  retry(): void;
  /**
   * The brief the card showed on its first paint (its server period), for Needs you to leave out;
   * null otherwise. Decided once with the presence, so it never changes after paint.
   */
  coveredBrief: string | null;
}

/** The slot's view: presence and covered brief decided from the first render's state and kept for the page's life. */
export function useTodaySlot(now: number): TodaySlotValue {
  const { state, error, retry } = useTodayState(now);
  const [decision] = useState<TodayDecision>(() => decideToday(state));
  const view = todaySlotView(decision.presence, state);
  return { view, state, error, retry, coveredBrief: decision.coveredBrief };
}

/**
 * The Today card: nothing, or the panel with its fixed-height body. Every body (rows, skeleton,
 * nothing today, failed) is the same labelled region that scrolls what does not fit, so a long
 * error, a longer translation or a phone's width never spills over Needs you. It takes focus when
 * its content can outgrow the box (rows, an error); the skeleton and the one-line empty never do.
 */
export function TodaySlot({ view, state, error, retry }: Omit<TodaySlotValue, "coveredBrief">) {
  const t = useT();
  if (view === "none") return null;
  const title = t("console.home.today.title");
  return (
    <Panel
      action={<AiMark size={16} />}
      description={t("console.home.today.description")}
      title={title}
    >
      <ScrollShadow
        aria-label={title}
        className={`${TODAY_BODY_HEIGHT} overflow-y-auto`}
        data-testid="home-today-body"
        data-view={view}
        role="region"
        tabIndex={view === "card" || view === "error" ? 0 : undefined}
      >
        {view === "card" && state.status === "known" ? (
          <TodayRows brief={state.brief} groups={state.groups} />
        ) : view === "skeleton" ? (
          <div
            aria-busy="true"
            aria-label={t("console.state.loading")}
            className="space-y-3"
            role="status"
          >
            <SkeletonBlock className="h-16 w-full rounded-surface" />
            <SkeletonBlock className="h-3 w-24" />
            <SkeletonBlock className="h-10 w-full rounded-control" />
            <SkeletonBlock className="h-10 w-full rounded-control" />
          </div>
        ) : view === "error" ? (
          <ErrorState compact error={error} onRetry={retry} />
        ) : (
          <p className="type-body m-0 flex h-full items-center justify-center text-muted">
            {t("console.home.today.empty")}
          </p>
        )}
      </ScrollShadow>
    </Panel>
  );
}

function TodayRows({ brief, groups }: { brief: TodayBrief | null; groups: TodayGroup[] }) {
  const t = useT();
  return (
    <div className="space-y-4" data-testid="home-today">
      {brief ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-surface border border-separator p-3"
          data-testid="home-today-brief"
        >
          <div className="min-w-0">
            <p className="type-label m-0 text-muted">{t("console.home.today.brief.label")}</p>
            <p className="type-body m-0">
              {brief.ready
                ? t("console.home.today.brief.ready")
                : t("console.home.today.brief.preparing")}
            </p>
          </div>
          {brief.ready && brief.job.link ? (
            <Link
              className={buttonVariants({ size: "sm", variant: "secondary" })}
              to={brief.job.link}
            >
              {t("console.home.today.brief.open")}
            </Link>
          ) : (
            <LifecycleChip label={t("console.home.today.status.pending")} status="pending" />
          )}
        </div>
      ) : null}
      {groups.map((g) => (
        <section key={g.area} aria-labelledby={`today-${g.area}`}>
          <h3 className="type-label m-0 mb-2 text-muted" id={`today-${g.area}`}>
            {t(`console.home.today.area.${g.area}`)}
          </h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {g.items.map((i) => (
              <li
                key={i.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-separator px-3 py-2"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <LifecycleChip
                    label={t(
                      `console.home.today.status.${i.status === "sent" ? "ready" : "pending"}`,
                    )}
                    status={i.status === "sent" ? "published" : "pending"}
                  />
                  <span className="type-body">{kindLabel(t, i.kind)}</span>
                  <span className="type-small text-muted">{formatDate(i.startedAt)}</span>
                </div>
                {i.link ? (
                  <Link
                    aria-label={`${t("console.home.today.open")}: ${kindLabel(t, i.kind)}`}
                    className={buttonVariants({ size: "sm", variant: "secondary" })}
                    to={i.link}
                  >
                    {t("console.home.today.open")}
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function kindLabel(t: ReturnType<typeof useT>, kind: string): string {
  if (kind === "term_report") return t("console.home.today.kind.term_report");
  if (kind === "family_weekly") return t("console.home.today.kind.family_weekly");
  return t("console.home.today.kind.other");
}
