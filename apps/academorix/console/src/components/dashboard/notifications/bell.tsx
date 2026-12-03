import { AiHint, useScreenHint } from "@/components/platform/ai-hint";
import { notify } from "@/components/platform/notify";
import {
  useActOnNotification,
  useApi,
  useBackgroundJobs,
  useMarkNotifications,
  useNotificationCounts,
} from "@academorix/api/react";
import type { BackgroundJob, InlineAction, Notification } from "@academorix/domain";
import { Bell, Gear, ListCheck, Lock } from "@gravity-ui/icons";
import { Button, Spinner } from "@heroui/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";

import {
  DictationJobsSection,
  useDictationJobsRunning,
} from "@/components/dashboard/assistant/dictation-jobs";
import { openJobs } from "@/components/platform/events";
import { Notice } from "@/components/platform";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

import { OverlaySheet, ResourceDrawer } from "../drawer";
import { ViewSegment } from "../layout/view-segment";
import { JobsCentre } from "./jobs-centre";
import { useNotificationLabels } from "./labels";
import { RunningJobs } from "./running-jobs";
import { Mark } from "@/components/platform/mark";

/**
 * Top-bar bell: unread badge, and the inbox in a floating drawer (the console's overlay
 * system: 8px inset, rounded, `md` width on the right ≥ 900px; a bottom sheet below).
 * Unread / All (ViewSegment), mark all read, inline actions (Going / Can't go / Pay /
 * Acknowledge — Pay navigates, never charges), infinite scroll, and links to the delivery
 * log and notification settings. A row opens its deep link and marks it read. Background jobs
 * the member started (sample data, imports, exports, bulk sends) show in a "Running" group on
 * top until they finish; the finish lands in the inbox as a notification (rows 20.3 / 20.14).
 * "All jobs" opens the jobs centre (V2), which the bell also mounts for the whole shell.
 */
export function NotificationBell() {
  const t = useT();
  const counts = useNotificationCounts();
  const jobs = useBackgroundJobs();
  const [open, setOpen] = useState(false);
  const unread = counts.data?.unread ?? 0;
  const local = useDictationJobsRunning();
  const running = (jobs.data?.items.some((j) => j.status === "running") ?? false) || local > 0;
  return (
    <>
      {/* One control: the Button opens the sheet itself (no wrapping trigger element, so no
          nested interactive controls — axe `nested-interactive`). */}
      <Button
        isIconOnly
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          unread
            ? t("console.ops.notifications.bellUnread", { count: unread })
            : t("console.ops.notifications.title")
        }
        className="relative size-11 sm:size-9"
        size="sm"
        variant="ghost"
        onPress={() => setOpen(true)}
      >
        <Bell aria-hidden className="size-4" />
        {unread > 0 ? (
          <span
            aria-hidden
            className="absolute end-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] leading-4 font-semibold text-danger-foreground ring-2 ring-background sm:-end-0.5 sm:-top-0.5"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : running ? (
          <Mark className="absolute end-1 top-1 size-2 animate-pulse bg-accent ring-2 ring-background" />
        ) : null}
      </Button>
      <OverlaySheet
        ariaLabel={t("console.ops.notifications.title")}
        isOpen={open}
        size="md"
        onOpenChange={setOpen}
      >
        {open ? <Inbox jobs={jobs.data?.items ?? []} onClose={() => setOpen(false)} /> : null}
      </OverlaySheet>
      <JobsCentre />
    </>
  );
}

type Folder = "unread" | "all";
const PAGE = 15;

function Inbox({ jobs, onClose }: { jobs: readonly BackgroundJob[]; onClose: () => void }) {
  const t = useT();
  const labels = useNotificationLabels();
  const api = useApi();
  const [folder, setFolder] = useState<Folder>("unread");
  // ACA-3186 (board SafetyAlwaysSuspended C): while the academy is suspended, child-safety notices
  // still reach the inbox (a safety read on the server); the rest of the academy is paused.
  const suspended = useConsoleSession().me?.academySuspended === true;
  const q = useInfiniteQuery({
    queryKey: ["notifications", "inbox", "infinite", folder],
    queryFn: ({ pageParam }) =>
      api.notifications({ folder, limit: PAGE, cursor: pageParam ?? undefined }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const mark = useMarkNotifications();
  const act = useActOnNotification();
  const navigate = useNavigate();
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  // "Let AI draft this" (plan ai-full-scope §5): at most one row of the inbox shows its hint.
  const hinted = useScreenHint(items);
  const counts = q.data?.pages[0]?.counts;

  // Infinite scroll: load the next page when the sentinel scrolls into view.
  const sentinel = useRef<HTMLLIElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: "120px" },
    );
    io.observe(el);
    return () => io.disconnect();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- items.length is the trigger: re-observe the sentinel after a page arrives
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, items.length]);

  const go = (to: string) => {
    onClose();
    void navigate(to);
  };

  const open = (n: Notification) => {
    if (!n.readAt) mark.mutate({ ids: [n.id], action: "read" });
    if (n.deepLink?.console) go(n.deepLink.console);
  };

  const runAction = (n: Notification, a: InlineAction) => {
    if (a.navigates) {
      // "Pay" opens the pay screen; the inbox never charges.
      if (!n.readAt) mark.mutate({ ids: [n.id], action: "read" });
      if (n.deepLink?.console) go(n.deepLink.console);
      return;
    }
    act.mutate(
      { notificationId: n.id, action: a.kind },
      {
        onSuccess: () =>
          notify.success(t("console.ops.notifications.actionDone", { action: a.label })),
        onError: (e) => notify.danger(e.message || t("console.ops.notifications.actionFailed")),
      },
    );
  };

  return (
    <ResourceDrawer
      bodyClassName="px-0 py-0"
      footerStart={
        <div className="flex items-center gap-4">
          <Link
            className="type-small font-medium text-link"
            to="/communication/notifications/log"
            onClick={onClose}
          >
            {t("console.ops.notifications.deliveryLog")}
          </Link>
          <button
            className="inline-flex items-center gap-1 type-small font-medium text-link"
            type="button"
            onClick={() => {
              onClose();
              openJobs();
            }}
          >
            <ListCheck aria-hidden className="size-4" />
            {t("console.jobs.allJobs")}
          </button>
          <Link
            aria-label={t("console.ops.notifications.settingsLabel")}
            className="inline-flex items-center gap-1 type-small text-muted hover:text-foreground"
            to="/settings/notifications"
            onClick={onClose}
          >
            <Gear aria-hidden className="size-4" />
            {t("console.ops.notifications.settings")}
          </Link>
        </div>
      }
      headerActions={
        <Button
          isDisabled={!counts?.unread || mark.isPending}
          size="sm"
          variant="ghost"
          onPress={() => mark.mutate({ ids: "all", action: "read" })}
        >
          {t("console.ops.notifications.markAllRead")}
        </Button>
      }
      hideCancel
      title={t("console.ops.notifications.title")}
      toolbar={
        <ViewSegment
          ariaLabel={t("console.ops.notifications.inboxFolder")}
          options={[
            {
              id: "unread",
              label: (
                <>
                  {t("console.ops.notifications.unread")}
                  {counts ? (
                    <span className="ms-1 text-muted tabular-nums">{counts.unread}</span>
                  ) : null}
                </>
              ),
              textValue: t("console.ops.notifications.unread"),
            },
            { id: "all", label: t("console.ops.notifications.all") },
          ]}
          value={folder}
          onChange={setFolder}
        />
      }
    >
      <RunningJobs jobs={jobs} />
      <DictationJobsSection className="border-b border-separator/60 px-5 py-3" />
      {suspended ? (
        <div className="px-5 pt-3">
          <Notice data-testid="suspended-inbox-notice" kind="info">
            {t("console.care.suspended.inbox.notice")}
          </Notice>
        </div>
      ) : null}
      <ul
        aria-busy={q.isPending}
        aria-label={t("console.ops.notifications.title")}
        className="py-1"
      >
        {q.isPending ? (
          <li className="flex items-center gap-2 px-5 py-6 type-small text-muted">
            <Spinner size="sm" /> {t("console.ops.notifications.loading")}
          </li>
        ) : q.isError ? (
          <li className="px-5 py-8 text-center type-small text-muted" role="alert">
            {t("console.ops.notifications.loadError")}{" "}
            <button
              className="font-medium text-link underline"
              type="button"
              onClick={() => void q.refetch()}
            >
              {t("console.ops.notifications.tryAgain")}
            </button>
          </li>
        ) : items.length === 0 ? (
          <li className="px-5 py-10 text-center type-small text-muted">
            {folder === "unread"
              ? t("console.ops.notifications.caughtUp")
              : t("console.ops.notifications.empty")}
          </li>
        ) : (
          items.map((n) => (
            <li key={n.id} className="border-b border-separator/60 last:border-b-0">
              {/* The row button and its inline actions are siblings, never nested. */}
              <button
                className="flex w-full gap-3 px-5 pt-3 pb-2 text-start hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                type="button"
                onClick={() => open(n)}
              >
                <Mark
                  className={clsx(
                    "mt-1.5 size-2 shrink-0",
                    n.readAt ? "bg-transparent" : "bg-link",
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={clsx(
                      "block type-small [overflow-wrap:anywhere]",
                      n.readAt ? "font-medium" : "font-semibold",
                    )}
                  >
                    {n.readAt ? null : (
                      <span className="sr-only">
                        {t("console.ops.notifications.unreadPrefix")}{" "}
                      </span>
                    )}
                    {labels.title(n)}
                  </span>
                  <span className="type-small line-clamp-2 block text-muted">{labels.body(n)}</span>
                  <span className="mt-0.5 flex items-center gap-1 type-caption text-muted">
                    {n.mandatory ? (
                      <Lock
                        aria-label={t("console.ops.notifications.required")}
                        className="size-3"
                      />
                    ) : null}
                    {labels.category(n.category)} · {labels.relative(n.createdAt)}
                  </span>
                </span>
              </button>
              {n.actions.length ? (
                <div className="flex flex-wrap items-center gap-2 ps-10 pe-5 pb-3">
                  {n.actedWith ? (
                    <span className="type-caption text-muted">
                      {n.actions.find((a) => a.kind === n.actedWith)?.label ??
                        t("console.ops.notifications.done")}{" "}
                      ✓
                    </span>
                  ) : (
                    n.actions.map((a) => (
                      <Button
                        key={a.kind}
                        aria-label={`${a.label}: ${labels.title(n)}`}
                        isDisabled={act.isPending}
                        size="sm"
                        variant={a.kind === "rsvp_not_going" ? "tertiary" : "secondary"}
                        onPress={() => runAction(n, a)}
                      >
                        {a.label}
                      </Button>
                    ))
                  )}
                </div>
              ) : null}
              {hinted?.id === n.id && n.ai ? (
                <div className="ps-10 pe-5 pb-3">
                  <AiHint
                    hint={n.ai}
                    place="inbox"
                    prompt={t("console.assistant.hint.prompt", { title: labels.title(n) })}
                  />
                </div>
              ) : null}
            </li>
          ))
        )}
        {hasNextPage ? (
          <li ref={sentinel} className="flex justify-center px-5 py-4">
            {isFetchingNextPage ? (
              <Spinner aria-label={t("console.ops.notifications.loadingMore")} size="sm" />
            ) : (
              <Button size="sm" variant="ghost" onPress={() => void fetchNextPage()}>
                {t("console.ops.notifications.loadMore")}
              </Button>
            )}
          </li>
        ) : null}
      </ul>
    </ResourceDrawer>
  );
}
