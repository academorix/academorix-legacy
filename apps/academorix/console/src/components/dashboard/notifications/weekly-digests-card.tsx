import type { ReportDigest, ReportScheduleView } from "@academorix/api";
import { useReportDigestPreview, useReportSchedules } from "@academorix/api/react";
import { CircleCheck, Clock } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { LifecycleChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import { SettingsCard } from "../settings/kit";
import { FormSkeleton } from "../ui";
import { recipientSummary, weeklyDigests } from "./r183-model";

/*
 * R1-83, /settings/notifications: the weekly report digests. Who gets which report, on which day
 * and hour, and what one person's email will say (the server builds the preview for that
 * recipient with their own permissions). Schedules are made and changed from Reports; this card
 * reads them. Nothing is sent from here.
 */

export function WeeklyDigestsCard() {
  const t = useT();
  const q = useReportSchedules();
  const rows = q.data ? weeklyDigests(q.data) : [];
  const [open, setOpen] = useState<{
    scheduleId: ReportScheduleView["id"];
    userId?: string;
  } | null>(null);
  return (
    <SettingsCard
      action={
        <Link
          className="type-small font-medium text-link underline-offset-2 hover:underline"
          to="/reports"
        >
          {t("console.notify.r183.digest.manage")}
        </Link>
      }
      helper={t("console.notify.r183.digest.helper")}
      title={t("console.notify.r183.digest.title")}
    >
      {q.isError ? (
        <ErrorState compact error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <FormSkeleton label={t("console.notify.r183.digest.loading")} rows={2} />
      ) : rows.length === 0 ? (
        <EmptyState
          pictogram="message"
          title={t("console.notify.r183.digest.empty")}
          why={t("console.notify.r183.digest.emptyWhy")}
        />
      ) : (
        <ul className="divide-y divide-separator rounded-surface border border-separator">
          {rows.map((s) => {
            const { shown, more } = recipientSummary(s.recipients);
            const isOpen = open?.scheduleId === s.id;
            return (
              <li key={s.id} className="space-y-3 px-3 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{s.reportName}</p>
                    <p className="type-small text-muted">
                      {s.summary}
                      {s.attachCsv ? ` · ${t("console.notify.r183.digest.csv")}` : ""}
                    </p>
                  </div>
                  <span className="flex items-center gap-2">
                    <LifecycleChip
                      label={
                        s.active
                          ? t("console.notify.r183.digest.on")
                          : t("console.notify.r183.digest.paused")
                      }
                      status={s.active ? "active" : "inactive"}
                    />
                    <Button
                      aria-expanded={isOpen}
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        setOpen(
                          isOpen ? null : { scheduleId: s.id, userId: s.recipients[0]?.userId },
                        )
                      }
                    >
                      {isOpen
                        ? t("console.notify.r183.digest.hide")
                        : t("console.notify.r183.digest.preview")}
                    </Button>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="type-caption text-muted">
                    {t("console.notify.r183.digest.sentTo")}
                  </span>
                  {shown.length === 0 ? (
                    <span className="type-small text-muted">
                      {t("console.notify.r183.digest.nobody")}
                    </span>
                  ) : (
                    shown.map((r) => (
                      <Chip key={r.userId} size="sm" variant="soft">
                        <Chip.Label>{r.name}</Chip.Label>
                      </Chip>
                    ))
                  )}
                  {more > 0 ? (
                    <span className="type-caption text-muted">
                      {t("console.notify.r183.digest.more", { count: more })}
                    </span>
                  ) : null}
                </div>
                {isOpen && open ? (
                  <DigestPreview
                    recipients={s.recipients}
                    scheduleId={s.id}
                    userId={open.userId}
                    onUser={(userId) => setOpen({ scheduleId: s.id, userId })}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </SettingsCard>
  );
}

function DigestPreview({
  scheduleId,
  userId,
  recipients,
  onUser,
}: {
  scheduleId: ReportScheduleView["id"];
  userId: string | undefined;
  recipients: ReportScheduleView["recipients"];
  onUser: (id: string) => void;
}) {
  const t = useT();
  const q = useReportDigestPreview(
    scheduleId,
    userId as ReportScheduleView["recipients"][number]["userId"] | undefined,
  );
  return (
    <div className="space-y-3 rounded-surface border border-separator bg-surface p-3">
      {recipients.length > 1 ? (
        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label={t("console.notify.r183.digest.previewAs")}
        >
          {recipients.map((r) => (
            <Button
              key={r.userId}
              aria-pressed={r.userId === userId}
              size="sm"
              variant={r.userId === userId ? "primary" : "tertiary"}
              onPress={() => onUser(r.userId)}
            >
              {r.name}
            </Button>
          ))}
        </div>
      ) : null}
      {q.isError ? (
        <ErrorState compact error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <FormSkeleton label={t("console.notify.r183.digest.previewLoading")} rows={2} />
      ) : (
        <DigestBody digest={q.data} />
      )}
    </div>
  );
}

function DigestBody({ digest }: { digest: ReportDigest }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <div>
        <p className="font-medium">{digest.reportTitle}</p>
        <p className="type-small text-muted">
          {digest.scopeLabel} · {digest.periodLabel}
        </p>
      </div>
      {digest.highlights.length ? (
        <dl className="grid gap-2 sm:grid-cols-3">
          {digest.highlights.map((h) => (
            <div key={h.label} className="rounded-surface border border-separator bg-surface p-2">
              <dt className="type-caption text-muted">{h.label}</dt>
              <dd className="font-medium">
                {h.tone ? (
                  <span className="sr-only">
                    {h.tone === "danger"
                      ? t("console.notify.r183.digest.toneDanger")
                      : t("console.notify.r183.digest.toneWarning")}{" "}
                  </span>
                ) : null}
                {h.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {digest.preview.rows.length ? (
        <ul className="divide-y divide-separator rounded-surface border border-separator bg-surface">
          {digest.preview.rows.map((r, i) => (
            <li key={i} className="grid gap-x-4 gap-y-0.5 px-2 py-1.5 type-small sm:grid-cols-2">
              {r.map((cell, j) => (
                <span key={j} className="flex min-w-0 gap-1.5">
                  <span className="shrink-0 text-muted">{digest.preview.columns[j]}:</span>
                  <span className="min-w-0 break-words">{cell}</span>
                </span>
              ))}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="type-caption text-muted">
        {t("console.notify.r183.digest.rows", {
          shown: digest.preview.rows.length,
          total: digest.totalRows,
        })}
      </p>
      <p className="flex items-center gap-1.5 type-small">
        {digest.delivery === "sent" ? (
          <CircleCheck aria-hidden className="size-4 text-success" />
        ) : (
          <Clock aria-hidden className="size-4 text-muted" />
        )}
        {digest.delivery === "sent"
          ? t("console.notify.r183.digest.deliverySent")
          : t("console.notify.r183.digest.deliveryWaiting")}
      </p>
    </div>
  );
}
