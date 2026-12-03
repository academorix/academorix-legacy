import type { PortraitView } from "@academorix/api";
import { useCancelPortrait, useInfinitePortraits } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";

import { useI18n, useT } from "@/components/i18n/i18n";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";

import { ConfirmDialog, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { PageShell } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { useAthleteNames } from "../showcase/shared";
import { RequestPortraitSheet } from "./request-portrait-sheet";
import { isCancellable, PortraitStatusChip, useFailureWord } from "./shared";

/*
 * /marketing/media-day: the Media day portrait jobs (ACA-867, board MediaDayPortraits), behind the
 * `mediaday` module flag (off everywhere until the privacy assessment is signed, ACA-1458). Staff
 * with `mediaday.manage` see every job, newest first, request one for an active athlete and cancel
 * one that still waits. A job never carries a picture: a finished portrait stays hidden until the
 * consent and the family's approval exist, and the page says so. Every state, name and refusal is
 * the server's answer; the page decides nothing about who may do what.
 */

const PAGE = 50;

function CancelAction({
  job,
  athlete,
  onAsk,
}: {
  job: PortraitView;
  athlete: string;
  onAsk: (job: PortraitView) => void;
}) {
  const t = useT();
  if (!isCancellable(job)) return null;
  return (
    <Button
      aria-label={t("console.mediaday.portraits.cancel.named", { athlete })}
      size="sm"
      variant="danger-soft"
      onPress={() => onAsk(job)}
    >
      {t("console.mediaday.portraits.cancel.action")}
    </Button>
  );
}

export function MediaDayPortraitsView() {
  const { t, format } = useI18n();
  const failure = useFailureWord();
  const names = useAthleteNames();
  const query = useInfinitePortraits({ limit: PAGE });
  const cancel = useCancelPortrait();
  const [requesting, setRequesting] = useState(false);
  const [cancelling, setCancelling] = useState<PortraitView | null>(null);

  const rows = useMemo(() => query.data?.pages.flatMap((p) => [...p.items]), [query.data]);
  const list = useResource<PortraitView, never>({
    noun: "portrait",
    plural: "portraits",
    list: {
      data: rows,
      isPending: query.isPending,
      isError: query.isError,
      error: query.error,
      isFetching: query.isFetching,
      refetch: query.refetch,
    },
  });

  const athleteName = (id: string) =>
    names.name(id) || t("console.mediaday.portraits.unknownAthlete");
  const date = (iso: string) =>
    format.date(iso, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  const columns: ResourceColumn<PortraitView>[] = [
    {
      id: "athlete",
      header: t("console.mediaday.portraits.col.athlete"),
      value: (j) => athleteName(j.athleteId),
      isPrimary: true,
    },
    {
      id: "status",
      header: t("console.mediaday.portraits.col.status"),
      value: (j) => j.status,
      cell: (j) => (
        <div className="flex flex-col items-start gap-1">
          <PortraitStatusChip status={j.status} />
          {failure(j.failureCode) ? (
            <span className="type-caption text-muted">{failure(j.failureCode)}</span>
          ) : null}
        </div>
      ),
      card: "status",
    },
    {
      id: "kit",
      header: t("console.mediaday.portraits.col.kit"),
      value: (j) => j.kitCount,
      align: "end",
      card: "field",
    },
    {
      id: "requested",
      header: t("console.mediaday.portraits.col.requested"),
      value: (j) => j.createdAt,
      cell: (j) => date(j.createdAt),
      card: "field",
    },
    {
      id: "actions",
      header: t("console.mediaday.portraits.col.actions"),
      sortable: false,
      csv: false,
      cell: (j) => (
        <CancelAction athlete={athleteName(j.athleteId)} job={j} onAsk={setCancelling} />
      ),
    },
  ];

  const requestButton = (
    <Button size="sm" variant="primary" onPress={() => setRequesting(true)}>
      {t("console.mediaday.portraits.request")}
    </Button>
  );

  return (
    <PageShell
      actions={requestButton}
      description={t("console.mediaday.portraits.intro")}
      title={t("console.mediaday.portraits.title")}
      variant="list"
    >
      <div className="space-y-5">
        <Notice kind="info" title={t("console.mediaday.portraits.notice.title")}>
          {t("console.mediaday.portraits.notice.body")}
        </Notice>
        {query.isError ? (
          <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
        ) : query.isPending ? (
          <RowsSkeleton label={t("console.mediaday.portraits.title")} rows={4} />
        ) : (
          <>
            <ResourceTable
              ariaLabel={t("console.mediaday.portraits.title")}
              autoLayouts={false}
              columns={columns}
              csvFilename="media-day-portraits"
              empty={{
                title: t("console.mediaday.portraits.empty.title"),
                description: t("console.mediaday.portraits.empty.body"),
                illustration: "primer-camera",
                action: requestButton,
              }}
              getRowId={(j) => j.id}
              initialSort={{ column: "requested", direction: "descending" }}
              resource={list}
            />
            {query.hasNextPage ? (
              <div className="flex justify-center">
                <Button
                  isDisabled={query.isFetchingNextPage}
                  variant="secondary"
                  onPress={() => void query.fetchNextPage()}
                >
                  {t("console.mediaday.portraits.more")}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
      <RequestPortraitSheet isOpen={requesting} onClose={() => setRequesting(false)} />
      <ConfirmDialog
        isOpen={cancelling !== null}
        spec={{
          title: t("console.mediaday.portraits.cancel.title"),
          body: t("console.mediaday.portraits.cancel.body", {
            athlete: cancelling ? athleteName(cancelling.athleteId) : "",
          }),
          confirmLabel: t("console.mediaday.portraits.cancel.confirm"),
          tone: "danger",
        }}
        onConfirm={async () => {
          if (!cancelling) return;
          try {
            await cancel.mutateAsync({ id: cancelling.id });
            notify.success(t("console.mediaday.portraits.cancel.done"));
          } catch (e) {
            notify.apiError(e);
            throw e;
          }
        }}
        onOpenChange={(open) => !open && setCancelling(null)}
      />
    </PageShell>
  );
}
