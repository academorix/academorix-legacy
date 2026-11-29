import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { type WaitlistEntryView, type WaitlistTeamView } from "@academorix/api";
import {
  useAdminWaitlist,
  useRemoveFromWaitlist,
  useRunWaitlist,
  useSendOffer,
} from "@academorix/api/react";
import { type WaitlistEntryId } from "@academorix/domain";
import { Ban, CircleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useI18n } from "@/components/i18n/i18n";
import { KpiStrip, MetricKpi } from "../analytics";
import { NotePrompt } from "../commerce/kit";
import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  runBulk,
  runWithToast,
  useResource,
  type ResourceColumn,
} from "../crud";
import { formatDate } from "../format";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { useActionRunner, type ActionDef } from "@/components/platform/actions";
import { Countdown, StatusChip, useEnrollmentLabels, WaitlistChip } from "./kit";
/*
 * /enrollment/waitlist — one queue per team. Places are the team's capacity (further capped
 * by the open registration window); an open offer holds its place. The server's sweep
 * expires unanswered offers and auto-offers freed places to the next child in line — the
 * page's one volt action runs it now. Offering out of turn needs a reason.
 */

export function WaitlistView() {
  const { t } = useI18n();
  const q = useAdminWaitlist();
  const run = useRunWaitlist();
  const offer = useSendOffer();
  const remove = useRemoveFromWaitlist();
  /** Entries being taken off the list: one from its row, several from the bulk bar. */
  const [removing, setRemoving] = useState<readonly WaitlistEntryView[] | null>(null);
  const [skipping, setSkipping] = useState<WaitlistEntryView | null>(null);

  const teams = q.data?.teams ?? [];
  const manage = q.data?.can.manage ?? false;
  const waiting = teams.reduce((n, x) => n + x.waiting, 0);
  const openOffers = teams.reduce((n, x) => n + x.openOffers, 0);
  // Only places a waiting child could take — a team with nobody queued isn't a waitlist problem.
  const free = teams.filter((x) => x.waiting > 0).reduce((n, x) => n + x.free, 0);
  const queued = teams.filter((x) => x.entries.length > 0);

  const runNow = async () => {
    try {
      const r = await run.mutateAsync({});
      const parts = [
        r.offered.length
          ? t("console.enrollment.waitlist.placesOffered", { count: r.offered.length })
          : null,
        r.expired.length
          ? t("console.enrollment.waitlist.offersExpired", { count: r.expired.length })
          : null,
      ].filter(Boolean);
      notify.success(parts.length ? parts.join(" · ") : t("console.enrollment.waitlist.upToDate"));
    } catch (e) {
      notify.danger(errorMessage(e));
    }
  };

  const offerNow = (e: WaitlistEntryView, reason?: string) =>
    runWithToast(
      () => offer.mutateAsync({ entryId: e.id as WaitlistEntryId, reason }),
      t("console.enrollment.waitlist.offered", {
        child: e.child.firstName,
        guardian: e.guardianName,
      }),
    );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        description={t("console.enrollment.waitlist.description")}
        module="M4"
        primary={
          manage
            ? {
                label: t("console.enrollment.waitlist.runAutoOffers"),
                module: "M4",
                onPress: () => void runNow(),
              }
            : undefined
        }
        status="live"
        title={t("console.enrollment.waitlist.title")}
      />
      {q.isPending ? (
        <RowsSkeleton label={t("console.enrollment.waitlist.loading")} />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <KpiStrip label={t("console.enrollment.waitlist.figures")}>
            <MetricKpi
              label={t("console.enrollment.waitlist.childrenWaiting")}
              value={waiting}
              detail={t("console.enrollment.waitlist.acrossTeams", { count: queued.length })}
            />
            <MetricKpi
              label={t("console.enrollment.waitlist.openOffers")}
              value={openOffers}
              detail={t("console.enrollment.waitlist.openOffersDetail")}
            />
            <MetricKpi
              label={t("console.enrollment.waitlist.freePlaces")}
              value={free}
              detail={
                free > 0 && waiting > 0
                  ? t("console.enrollment.waitlist.runToFill")
                  : t("console.enrollment.waitlist.afterOpenOffers")
              }
              tone={free > 0 && waiting > 0 ? "warning" : undefined}
            />
          </KpiStrip>
          {queued.length === 0 ? (
            <EmptyState
              title={t("console.enrollment.waitlist.empty")}
              why={t("console.enrollment.waitlist.emptyHint")}
            />
          ) : (
            queued.map((x) => (
              <TeamQueue
                key={x.team.id}
                manage={manage}
                team={x}
                onOffer={(e) => (e.position === 1 ? void offerNow(e) : setSkipping(e))}
                onRemove={(entries) => {
                  // Only waiting or offered entries can come off the list.
                  const live = entries.filter(
                    (e) => e.status === "waiting" || e.status === "offered",
                  );
                  if (live.length === 0) notify.warning(t("console.bulk.result.none"));
                  else setRemoving(live);
                }}
              />
            ))
          )}
        </>
      )}
      <NotePrompt
        required
        confirmLabel={t("console.enrollment.waitlist.removeConfirm")}
        description={t("console.enrollment.waitlist.removeHint")}
        isOpen={removing !== null}
        label={t("console.enrollment.waitlist.why")}
        title={
          removing && removing.length > 1
            ? t("console.enrollment.waitlist.removeBulkTitle", { count: removing.length })
            : t("console.enrollment.waitlist.removeTitle", {
                child: removing?.[0]?.child.firstName ?? "",
              })
        }
        tone="danger"
        onOpenChange={(v) => !v && setRemoving(null)}
        onSubmit={(reason) =>
          removing && removing.length > 1
            ? runBulk(
                t,
                removing,
                (e) => remove.mutateAsync({ entryId: e.id as WaitlistEntryId, reason }),
                { done: (count) => t("console.enrollment.waitlist.removedBulk", { count }) },
              )
            : runWithToast(
                () => remove.mutateAsync({ entryId: removing![0]!.id as WaitlistEntryId, reason }),
                t("console.enrollment.waitlist.removed"),
              )
        }
      />
      <NotePrompt
        required
        confirmLabel={t("console.enrollment.waitlist.offerThePlace")}
        description={t("console.enrollment.waitlist.skipHint", {
          child: skipping?.child.firstName ?? t("console.enrollment.waitlist.thisChild"),
          position: skipping?.position ?? "?",
        })}
        isOpen={skipping !== null}
        label={t("console.enrollment.waitlist.skipReason")}
        title={t("console.enrollment.waitlist.offerOutOfTurn")}
        onOpenChange={(v) => !v && setSkipping(null)}
        onSubmit={(reason) => offerNow(skipping!, reason)}
      />
    </div>
  );
}

function TeamQueue({
  team: t,
  manage,
  onOffer,
  onRemove,
}: {
  team: WaitlistTeamView;
  manage: boolean;
  onOffer: (e: WaitlistEntryView) => void;
  onRemove: (entries: readonly WaitlistEntryView[]) => void;
}) {
  const { t: tr } = useI18n();
  const labels = useEnrollmentLabels();
  const [showHistory, setShowHistory] = useState(false);
  const live = t.entries.filter((e) => e.status === "waiting" || e.status === "offered");
  const history = t.entries.filter((e) => e.status !== "waiting" && e.status !== "offered");
  const rows = showHistory ? t.entries : live;
  const resource = useResource({
    noun: tr("console.enrollment.waitlist.noun"),
    plural: tr("console.enrollment.waitlist.plural"),
    module: "M4",
    list: { data: rows, isPending: false, isError: false, error: null, refetch: () => undefined },
  });
  /*
   * The action system (R1-11): offering a place or taking a child off the list reaches a family,
   * so each asks in place by cost "people". Offering out of turn needs a reason, which its
   * dialog collects. Only a manager sees any of them (the server's `can.manage`).
   */
  const runner = useActionRunner();
  const live2 = (e: WaitlistEntryView) => e.status === "waiting" || e.status === "offered";
  const noPlace = (): string | null =>
    t.free === 0 ? tr("console.enrollment.waitlist.noFreePlace") : null;
  const actionDefs: ActionDef<WaitlistEntryView>[] = manage
    ? [
        {
          id: "offer",
          label: tr("console.enrollment.waitlist.offerPlace"),
          needs: "one",
          cost: "people",
          appliesTo: (e) => e.status === "waiting" && e.position === 1,
          notNow: noPlace,
          run: ([e]) => onOffer(e!),
        },
        {
          id: "offerOutOfTurn",
          label: tr("console.enrollment.waitlist.offerOutOfTurn"),
          needs: "one",
          cost: "people",
          collects: true,
          appliesTo: (e) => e.status === "waiting" && e.position !== 1,
          notNow: noPlace,
          run: ([e]) => onOffer(e!),
        },
        {
          id: "remove",
          label: tr("console.enrollment.waitlist.remove"),
          needs: "many",
          cost: "people",
          tone: "danger",
          collects: true,
          appliesTo: live2,
          audience: (picked) => picked.filter(live2).length,
          run: (picked) => onRemove(picked),
        },
      ]
    : [];
  const columns: readonly ResourceColumn<WaitlistEntryView>[] = [
    {
      id: "position",
      header: "#",
      renamable: false,
      sortable: true,
      width: 64,
      card: "status",
      value: (e) => e.position ?? Number.MAX_SAFE_INTEGER,
      cell: (e) => <span className="type-data font-semibold">{e.position ?? "—"}</span>,
    },
    {
      id: "child",
      header: tr("console.enrollment.waitlist.child"),
      isPrimary: true,
      sortable: true,
      value: (e) => `${e.child.firstName} ${e.child.lastName}`,
      cell: (e) => (
        <>
          <span className="font-medium">
            {e.child.firstName} {e.child.lastName}
          </span>
          <span className="type-small block text-muted">
            {tr("console.enrollment.waitlist.age", { age: e.age })}
          </span>
        </>
      ),
    },
    {
      id: "guardian",
      header: tr("console.enrollment.waitlist.guardian"),
      card: "subtitle",
      value: (e) => e.guardianName,
    },
    {
      id: "priority",
      header: tr("console.enrollment.waitlist.priority"),
      card: "field",
      value: (e) => labels.waitlistPriority(e.priority),
    },
    {
      id: "joined",
      header: tr("console.enrollment.waitlist.joined"),
      sortable: true,
      card: "field",
      value: (e) => e.joinedAt,
      cell: (e) => (
        <span className="type-data whitespace-nowrap">{formatDate(e.joinedAt.slice(0, 10))}</span>
      ),
    },
    {
      id: "status",
      header: tr("console.enrollment.waitlist.status"),
      card: "status",
      value: (e) => e.status,
      cell: (e) => <WaitlistChip status={e.status} />,
    },
    {
      id: "offer",
      header: tr("console.enrollment.waitlist.offer"),
      csv: false,
      cell: (e) =>
        e.offer ? <Countdown offer={e.offer} /> : <span className="text-muted">—</span>,
    },
  ];
  return (
    <Panel
      action={
        <StatusChip
          icon={t.free > 0 ? CircleExclamation : Ban}
          label={
            t.free > 0
              ? tr("console.enrollment.waitlist.freePlacesCount", { count: t.free })
              : tr("console.enrollment.waitlist.full")
          }
          tone={t.free > 0 ? "warning" : "default"}
        />
      }
      bodyClassName="px-0 pb-2"
      description={
        <>
          {t.team.branchName} · <span className="type-data">{t.enrolled}</span>{" "}
          {tr("console.enrollment.waitlist.of")} <span className="type-data">{t.capacity}</span>{" "}
          {tr("console.enrollment.waitlist.enrolled")}
          {t.openOffers
            ? ` · ${tr("console.enrollment.waitlist.heldByOffers", { count: t.openOffers })}`
            : ""}
          {t.window
            ? ` · ${t.window.name}${t.window.remaining !== null ? `: ${tr("console.enrollment.waitlist.left", { count: t.window.remaining })}` : ""}`
            : ""}
        </>
      }
      title={t.team.name}
    >
      <ResourceTable
        ariaLabel={tr("console.enrollment.waitlist.caption", { team: t.team.name })}
        actions={manage ? { defs: actionDefs, runner } : undefined}
        columns={columns}
        csvFilename={`waitlist-${t.team.name}`}
        empty={{ title: tr("console.enrollment.waitlist.empty") }}
        getRowId={(e) => e.id}
        initialSort={{ column: "position", direction: "ascending" }}
        pageSize={10}
        resource={resource}
        tableId="waitlist"
      />
      {history.length ? (
        <div className="px-4 pt-2">
          <Button size="sm" variant="ghost" onPress={() => setShowHistory((v) => !v)}>
            {showHistory
              ? tr("console.enrollment.waitlist.hideHistory")
              : tr("console.enrollment.waitlist.showHistory", { count: history.length })}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}
