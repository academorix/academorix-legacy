import { useBackgroundJobs, useNotificationCounts, useNotifications } from "@academorix/api/react";
import { latestRelease } from "@academorix/domain";
import { Gear } from "@gravity-ui/icons";
import { Chip, Tabs } from "@heroui/react";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Link } from "react-router";

import {
  DictationJobsSection,
  useDictationJobs,
  useDictationJobsRunning,
} from "@/components/dashboard/assistant/dictation-jobs";
import { JobRow } from "@/components/dashboard/notifications/jobs-centre";
import { groupJobs } from "@/components/dashboard/notifications/jobs-centre-model";
import { RowsSkeleton } from "@/components/dashboard/ui";
import { useI18n } from "@/components/i18n/i18n";

import { EmptyState } from "../empty-state";
import { ErrorState } from "../error-state";
import { usePanelSlot } from "../shell/panel-slot";
import { ActivityRow, RowKeysHint } from "./activity-row";
import {
  ACTIVITY_TABS,
  clusterJobs,
  recentUpdates,
  sortNeedsYou,
  waitingItems,
  type ActivityTab,
} from "./activity-model";

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};
const useOnline = () =>
  useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );

/**
 * Activity (R1-08), the panel in the shell's slot: Needs you, Jobs, Updates. Needs you is the only tab
 * that counts on the Activity badge. Each tab has its own loading, empty, error and offline state.
 */
export function ActivityPanel() {
  const { t } = useI18n();
  const [tab, setTab] = useState<ActivityTab>("needs-you");
  const counts = useNotificationCounts();
  const jobs = useBackgroundJobs();
  const needs = counts.data?.needsYou ?? 0;
  // The dictation pack download is client-only work: it counts with the member's server jobs.
  const localRunning = useDictationJobsRunning();
  const running =
    (jobs.data?.items.filter((j) => j.status === "running").length ?? 0) + localRunning;
  const names: Record<ActivityTab, string> = {
    "needs-you": t("console.activityPanel.tab.needsYou"),
    jobs: t("console.activityPanel.tab.jobs"),
    updates: t("console.activityPanel.tab.updates"),
  };
  return (
    <div className="flex min-h-full flex-col" data-testid="activity-panel">
      <Tabs
        className="flex min-h-0 flex-1 flex-col"
        selectedKey={tab}
        variant="secondary"
        onSelectionChange={(k) => setTab(String(k) as ActivityTab)}
      >
        <Tabs.ListContainer className="px-4">
          <Tabs.List aria-label={t("console.activityPanel.tabs")}>
            {ACTIVITY_TABS.map((id) => (
              <Tabs.Tab key={id} id={id}>
                {names[id]}
                {id === "needs-you" && needs > 0 ? (
                  <>
                    <Chip aria-hidden className="ms-1.5" data-count="for-you" size="sm">
                      {needs > 99 ? "99+" : needs}
                    </Chip>
                    <span className="sr-only">
                      {t("console.activityPanel.countWaiting", { count: needs })}
                    </span>
                  </>
                ) : null}
                {id === "jobs" && running > 0 ? (
                  <>
                    <span aria-hidden className="ms-1.5 text-muted tabular-nums">
                      {running}
                    </span>
                    <span className="sr-only">
                      {t("console.activityPanel.countRunning", { count: running })}
                    </span>
                  </>
                ) : null}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="min-h-0 flex-1" id="needs-you">
          <NeedsYouTab />
        </Tabs.Panel>
        <Tabs.Panel className="min-h-0 flex-1" id="jobs">
          <JobsTab />
        </Tabs.Panel>
        <Tabs.Panel className="min-h-0 flex-1" id="updates">
          <UpdatesTab />
        </Tabs.Panel>
      </Tabs>
      <footer className="sticky bottom-0 mt-auto flex items-center justify-between gap-3 border-t border-separator bg-background px-4 py-2">
        <RowKeysHint />
        <Link
          className="ms-auto inline-flex items-center gap-1 type-small text-muted hover:text-foreground"
          to="/settings/notifications"
        >
          <Gear aria-hidden className="size-4" />
          {t("console.ops.notifications.settings")}
        </Link>
      </footer>
    </div>
  );
}

/** The nine data states a tab shares: loading, offline, error, empty; the list otherwise. */
function TabBody({
  pending,
  error,
  hasData,
  empty,
  onRetry,
  emptyTitle,
  emptyWhy,
  children,
}: {
  pending: boolean;
  error: unknown;
  hasData: boolean;
  empty: boolean;
  onRetry: () => void;
  emptyTitle: string;
  emptyWhy: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const online = useOnline();
  if (!hasData && !online) {
    return (
      <EmptyState
        action={undefined}
        pictogram="report"
        title={t("console.activityPanel.offlineTitle")}
        why={t("console.activityPanel.offlineWhy")}
      />
    );
  }
  if (pending) return <RowsSkeleton label={t("console.activityPanel.loading")} rows={4} />;
  if (error && !hasData) return <ErrorState compact error={error} onRetry={onRetry} />;
  if (empty) return <EmptyState pictogram="report" title={emptyTitle} why={emptyWhy} />;
  return children;
}

function NeedsYouTab() {
  const { t } = useI18n();
  const slot = usePanelSlot();
  const q = useNotifications({ tab: "needs-you", limit: 100 });
  const items = useMemo(() => sortNeedsYou(waitingItems(q.data?.items ?? [])), [q.data]);
  return (
    <TabBody
      emptyTitle={t("console.activityPanel.needs.emptyTitle")}
      emptyWhy={t("console.activityPanel.needs.emptyWhy")}
      empty={items.length === 0}
      error={q.error}
      hasData={q.data !== undefined}
      pending={q.isPending}
      onRetry={() => void q.refetch()}
    >
      <ul aria-label={t("console.activityPanel.tab.needsYou")}>
        {items.map((n) => (
          <ActivityRow key={n.id} needsYou n={n} onGo={slot.close} />
        ))}
      </ul>
    </TabBody>
  );
}

function UpdatesTab() {
  const { t } = useI18n();
  const slot = usePanelSlot();
  const q = useNotifications({ tab: "updates", limit: 50 });
  const [now] = useState(() => Date.now());
  const items = useMemo(() => recentUpdates(q.data?.items ?? [], now), [q.data, now]);
  const release = latestRelease("console");
  const key = (k: string) => k as Parameters<typeof t>[0];
  const showNews = release !== null;
  return (
    <TabBody
      emptyTitle={t("console.activityPanel.updates.emptyTitle")}
      emptyWhy={t("console.activityPanel.updates.emptyWhy")}
      empty={items.length === 0 && !showNews}
      error={q.error}
      hasData={q.data !== undefined}
      pending={q.isPending && !showNews}
      onRetry={() => void q.refetch()}
    >
      {release ? (
        <section
          aria-label={t("console.activityPanel.whatsNew", { version: release.version })}
          className="border-b border-separator/60 px-4 py-3"
        >
          <h3 className="mb-2 type-caption font-semibold tracking-wide text-muted uppercase">
            {t("console.activityPanel.whatsNew", { version: release.version })}
          </h3>
          <ul className="space-y-2">
            {release.items.console.map((i) => (
              <li key={i.title}>
                <p className="type-small font-medium">{t(key(i.title))}</p>
                <p className="type-small text-muted">{t(key(i.body))}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {q.isPending ? (
        <RowsSkeleton label={t("console.activityPanel.loading")} rows={2} />
      ) : q.isError ? (
        <ErrorState compact error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <ul aria-label={t("console.activityPanel.tab.updates")}>
          {items.map((n) => (
            <ActivityRow key={n.id} n={n} needsYou={false} onGo={slot.close} />
          ))}
        </ul>
      )}
      <p className="px-4 py-3 type-caption text-muted">{t("console.activityPanel.updates.kept")}</p>
    </TabBody>
  );
}

function JobsTab() {
  const { t } = useI18n();
  const slot = usePanelSlot();
  const q = useBackgroundJobs();
  const local = useDictationJobs().length;
  const groups = useMemo(() => groupJobs(q.data?.items ?? []), [q.data]);
  const sections = [
    {
      id: "running",
      title: t("console.jobs.running", { count: groups.running.length }),
      jobs: groups.running,
    },
    { id: "recent", title: t("console.jobs.recent"), jobs: groups.finished },
  ].filter((s) => s.jobs.length > 0);
  return (
    <TabBody
      emptyTitle={t("console.jobs.emptyTitle")}
      emptyWhy={t("console.jobs.emptyWhy")}
      empty={sections.length === 0 && local === 0}
      error={q.error}
      // The device's own work (dictation) shows while the server's list loads or fails.
      hasData={q.data !== undefined || local > 0}
      pending={q.isPending && local === 0}
      onRetry={() => void q.refetch()}
    >
      <div className="space-y-5 px-4 py-3">
        <DictationJobsSection />
        {sections.map((s) => (
          <section key={s.id} aria-label={s.title}>
            <h3 className="mb-2 type-caption font-semibold tracking-wide text-muted uppercase">
              {s.title}
            </h3>
            <div className="space-y-3">
              {clusterJobs(s.jobs).map((c) => (
                <div key={c.kind}>
                  {c.jobs.length > 1 ? (
                    <h4 className="mb-1 type-caption font-medium text-muted">
                      {t("console.activityPanel.jobsGroup", {
                        kind: t(`console.jobs.kind.${c.kind}`),
                        count: c.jobs.length,
                      })}
                    </h4>
                  ) : null}
                  <ul className="divide-y divide-separator/60 rounded-surface border border-separator/60 bg-surface">
                    {c.jobs.map((j) => (
                      <li key={j.id}>
                        <JobRow focused={false} job={j} onClose={slot.close} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ))}
        {q.isPending ? (
          <RowsSkeleton label={t("console.activityPanel.loading")} rows={2} />
        ) : q.isError && !q.data ? (
          <ErrorState compact error={q.error} onRetry={() => void q.refetch()} />
        ) : null}
        <p className="type-caption text-muted">{t("console.jobs.keptNote")}</p>
      </div>
    </TabBody>
  );
}
