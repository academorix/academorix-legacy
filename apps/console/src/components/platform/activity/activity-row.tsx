import { useActOnNotification, useMarkNotifications } from "@academorix/api/react";
import type { InlineAction, Notification } from "@academorix/domain";
import { Archive, ArrowUpRightFromSquare, Check, Lock } from "@gravity-ui/icons";
import { Button, Kbd } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useNotificationLabels } from "@/components/dashboard/notifications/labels";
import { useI18n } from "@/components/i18n/i18n";

import { isTypingTarget } from "../command-center/shortcuts";
import { notify } from "../notify";
import { useSingleKeyShortcuts } from "../preferences";
import { Mark } from "../mark";
import { AttentionChip } from "../status";
import { deadlineState, rowKeyAction } from "./activity-model";

/**
 * One Activity row. In Needs you it carries the answer (the inline actions, or Open when only a
 * page can answer), the deadline, and the two quiet actions; in Updates it is read-only news with
 * the same two quiet actions. The quiet actions show on hover and on focus (always on touch), and
 * stay on the keys E (archive) and H (mark read) on a desktop. The answers are buttons only: no key,
 * no swipe, because Pay and RSVP reach other people or move money.
 */
export function ActivityRow({
  n,
  needsYou,
  onGo,
}: {
  n: Notification;
  needsYou: boolean;
  onGo: () => void;
}) {
  const { t, formatLocale } = useI18n();
  const labels = useNotificationLabels();
  const navigate = useNavigate();
  const mark = useMarkNotifications();
  const act = useActOnNotification();
  const keysOn = useSingleKeyShortcuts();
  const title = labels.title(n);
  const unread = n.readAt === null;
  const link = n.deepLink?.console ?? null;
  const [now] = useState(() => Date.now());
  const state = needsYou ? deadlineState(n.deadline, now) : null;
  const dateWords = useMemo(
    () =>
      n.deadline
        ? new Intl.DateTimeFormat(formatLocale, { dateStyle: "full", timeStyle: "short" }).format(
            new Date(n.deadline),
          )
        : null,
    [n.deadline, formatLocale],
  );

  const go = () => {
    if (unread) mark.mutate({ ids: [n.id], action: "read" });
    if (link) {
      onGo();
      void navigate(link);
    }
  };
  const read = () => {
    if (unread) mark.mutate({ ids: [n.id], action: "read" });
  };
  const archive = () =>
    mark.mutate(
      { ids: [n.id], action: "archive" },
      {
        onSuccess: () => notify.success(t("console.activityPanel.archived")),
        onError: () => notify.danger(t("console.activityPanel.archiveFailed")),
      },
    );
  const runAction = (a: InlineAction) => {
    if (a.navigates) {
      // Pay opens the pay screen; Activity never charges.
      go();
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
    <li
      aria-keyshortcuts={keysOn ? "E H" : undefined}
      className="group relative border-b border-separator/60 last:border-b-0"
      data-testid="activity-row"
      onKeyDown={(e) => {
        if (!keysOn || e.defaultPrevented || isTypingTarget(e.target)) return;
        const a = rowKeyAction(e);
        if (a === "archive") {
          e.preventDefault();
          archive();
        } else if (a === "read") {
          e.preventDefault();
          read();
        }
      }}
    >
      <div className="flex gap-3 px-4 pt-3 pb-2">
        <Mark className={clsx("mt-1.5 size-2 shrink-0", unread ? "bg-link" : "bg-transparent")} />
        <div className="min-w-0 flex-1">
          <button
            className="block w-full text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            type="button"
            onClick={go}
          >
            <span
              className={clsx(
                "type-small block [overflow-wrap:anywhere]",
                unread ? "font-semibold" : "font-medium",
              )}
            >
              {unread ? (
                <span className="sr-only">{t("console.ops.notifications.unreadPrefix")} </span>
              ) : null}
              {title}
            </span>
            <span className="type-small line-clamp-2 block text-muted">{labels.body(n)}</span>
          </button>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 type-caption text-muted">
            {n.mandatory ? (
              <Lock aria-label={t("console.ops.notifications.required")} className="size-3" />
            ) : null}
            <span>
              {labels.category(n.category)} · {labels.relative(n.createdAt)}
            </span>
          </p>
          {needsYou && n.deadline && dateWords ? (
            <p className="mt-1 flex flex-wrap items-center gap-2 type-caption">
              {state === "overdue" ? (
                <AttentionChip
                  label={t("console.activityPanel.deadline.overdueChip")}
                  status="action_required"
                />
              ) : state === "soon" ? (
                <AttentionChip
                  label={t("console.activityPanel.deadline.soonChip")}
                  status="warning"
                />
              ) : null}
              <time dateTime={n.deadline}>
                <span aria-hidden className="text-muted">
                  {state === "overdue"
                    ? t("console.activityPanel.deadline.overdue", {
                        when: labels.relative(n.deadline),
                      })
                    : t("console.activityPanel.deadline.due", {
                        when: labels.relative(n.deadline),
                      })}
                </span>
                <span className="sr-only">
                  {t("console.activityPanel.deadline.date", { date: dateWords })}
                </span>
              </time>
            </p>
          ) : null}
        </div>
        <div
          className={clsx(
            "flex shrink-0 items-start gap-0.5",
            "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100",
          )}
        >
          {unread ? (
            <Button
              isIconOnly
              aria-keyshortcuts={keysOn ? "H" : undefined}
              aria-label={t("console.activityPanel.markReadLabel", { title })}
              className="size-8"
              size="sm"
              variant="ghost"
              onPress={read}
            >
              <Check aria-hidden className="size-4" />
            </Button>
          ) : null}
          <Button
            isIconOnly
            aria-keyshortcuts={keysOn ? "E" : undefined}
            aria-label={t("console.activityPanel.archiveLabel", { title })}
            className="size-8"
            isPending={mark.isPending && mark.variables?.action === "archive"}
            size="sm"
            variant="ghost"
            onPress={archive}
          >
            <Archive aria-hidden className="size-4" />
          </Button>
        </div>
      </div>
      {needsYou ? (
        <div className="flex flex-wrap items-center gap-2 ps-9 pe-4 pb-3">
          {n.actions.length ? (
            n.actions.map((a) => (
              <Button
                key={a.kind}
                aria-label={`${a.label}: ${title}`}
                isDisabled={act.isPending}
                size="sm"
                variant={a.kind === "rsvp_not_going" ? "tertiary" : "secondary"}
                onPress={() => runAction(a)}
              >
                {a.label}
              </Button>
            ))
          ) : link ? (
            <Button
              aria-label={t("console.activityPanel.openLabel", { title })}
              size="sm"
              variant="secondary"
              onPress={go}
            >
              <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.activityPanel.open")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** The E and H hints at the foot of a tab; nothing when the person turned single keys off. */
export function RowKeysHint() {
  const { t } = useI18n();
  const on = useSingleKeyShortcuts();
  if (!on) return null;
  return (
    <p className="hidden items-center gap-3 type-caption text-muted [@media(hover:hover)]:flex">
      <span className="inline-flex items-center gap-1">
        <Kbd>
          <Kbd.Content>E</Kbd.Content>
        </Kbd>
        {t("console.activityPanel.keyArchive")}
      </span>
      <span className="inline-flex items-center gap-1">
        <Kbd>
          <Kbd.Content>H</Kbd.Content>
        </Kbd>
        {t("console.activityPanel.keyRead")}
      </span>
    </p>
  );
}
