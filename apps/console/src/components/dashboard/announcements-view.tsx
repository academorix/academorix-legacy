import { useT } from "@/lib/i18n";
import { useAnnouncements } from "@academorix/api/react";
import { Pin } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useCan } from "@refinedev/core";
import { useNavigate } from "react-router";

import { formatDate } from "./format";
import { EmptyNote, ErrorNote, PageHeader, Panel, RowsSkeleton } from "./ui";

export function AnnouncementsView() {
  const t = useT();
  const q = useAnnouncements();
  const navigate = useNavigate();
  const canSend = useCan({ resource: "announcements", action: "create" });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader description="What families and coaches see in the app" title="Announcements" />
        <Button
          isDisabled={canSend.data?.can === false}
          onPress={() => navigate("/announcements/new")}
        >
          Send announcement
        </Button>
      </div>
      {q.isError ? (
        <Panel title="Announcements">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Panel>
      ) : q.isPending ? (
        <Card className="p-4">
          <RowsSkeleton label={t("console.common.loading.announcements")} rows={4} />
        </Card>
      ) : q.data.length === 0 ? (
        <Card>
          <EmptyNote title="No announcements yet" />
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
                        Pinned
                      </span>
                    ) : null}
                  </header>
                  <p className="type-small mt-0.5 text-muted">
                    {a.author} · {a.audience} ·{" "}
                    <time dateTime={a.publishedAt}>{formatDate(a.publishedAt)}</time>
                  </p>
                  <p className="mt-2 max-w-prose text-sm whitespace-pre-line">{a.body}</p>
                </article>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
