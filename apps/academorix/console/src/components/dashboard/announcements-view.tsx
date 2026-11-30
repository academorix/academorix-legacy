import { EmptyState } from "@/components/platform/empty-state";
import { PageState } from "@/components/platform/page-states";
import { useT } from "@/components/i18n/i18n";
import { useAnnouncements, useReportAnnouncementsSeen } from "@academorix/api/react";
import type { Announcement } from "@academorix/domain";
import { Pin } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useCan } from "@refinedev/core";
import { Link, useNavigate } from "react-router";

import { formatDate } from "./format";
import { PageHeader } from "./ui";

export function AnnouncementsView() {
  const t = useT();
  const q = useAnnouncements();
  // Opening the feed is a read receipt for what it shows (the announcement read rate).
  useReportAnnouncementsSeen(q.data);
  const navigate = useNavigate();
  const canSend = useCan({ resource: "announcements", action: "create" });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader
          description={t("console.announcements.whatFamiliesAndCoachesSee")}
          title={t("nav.item.announcements")}
        />
        <Button
          isDisabled={canSend.data?.can === false}
          onPress={() => navigate("/communication/announcements/new")}
        >
          {t("console.ops.notifications.announce.title")}
        </Button>
      </div>
      <PageState
        error={q.error}
        isPending={q.isPending}
        label={t("console.common.loading.announcements")}
        onRetry={() => void q.refetch()}
        rows={4}
      >
        {q.data ? (
          q.data.length === 0 ? (
            <Card>
              <EmptyState title={t("console.announcements.noAnnouncementsYet")} />
            </Card>
          ) : (
            <ul className="space-y-3">
              {q.data.map((a) => (
                <li key={a.id}>
                  <Card className="gap-2 p-4">
                    <article>
                      <header className="flex flex-wrap items-start justify-between gap-2">
                        <h2 className="type-h3">{a.title}</h2>
                        {a.pinned ? (
                          <span className="type-small inline-flex items-center gap-1 font-semibold text-link">
                            <Pin aria-hidden className="size-3.5" />
                            {t("mobile.announcements.pinned")}
                          </span>
                        ) : null}
                      </header>
                      <p className="type-small mt-0.5 text-muted">
                        {a.author} · {a.audience} ·{" "}
                        <time dateTime={a.publishedAt}>{formatDate(a.publishedAt)}</time>
                      </p>
                      <p className="mt-2 max-w-prose type-small whitespace-pre-line">{a.body}</p>
                      <DeliveryProgress announcement={a} />
                    </article>
                  </Card>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </PageState>
    </div>
  );
}

/**
 * Delivery progress for staff who may send (ACA-2120): "Sending to N people · X of N done"
 * while the background fan-out runs (the feed refetches meanwhile; it stops once the status is
 * `sent` or `sent_with_failures`), and "N couldn't be sent" (failed or bounced sends, the
 * recipients a stuck send gave up on included) with a link to the delivery log filtered to this
 * announcement (ACA-2134). Words and numbers, never colour alone.
 */
function DeliveryProgress({ announcement: a }: { announcement: Announcement }) {
  const t = useT();
  const p = a.progress;
  if (!p) return null;
  const sending = a.status === "sending";
  if (!sending && p.failed === 0) return null;
  return (
    <p aria-live="polite" className="type-small mt-2 text-muted">
      {sending
        ? t("console.announcements.sendingProgress", {
            total: p.recipients,
            done: Math.min(p.handled, p.recipients),
          })
        : null}
      {sending && p.failed > 0 ? " · " : null}
      {p.failed > 0 ? (
        <Link
          className="text-link underline"
          to={`/communication/notifications/log?announcementId=${encodeURIComponent(a.id)}`}
        >
          {t("console.announcements.failedSends", { count: p.failed })}
        </Link>
      ) : null}
    </p>
  );
}
