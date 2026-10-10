import { notify } from "@/components/platform/notify";
import { type WaitlistEntryView, type WaitlistTeamView } from "@academorix/api";
import {
  useAdminWaitlist,
  useRemoveFromWaitlist,
  useRunWaitlist,
  useSendOffer,
} from "@academorix/api/react";
import { WAITLIST_PRIORITY_LABELS, type WaitlistEntryId } from "@academorix/domain";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { KpiStrip, MetricKpi } from "../analytics";
import { NotePrompt } from "../commerce/kit";
import { errorMessage, ResourcePageHeader, runWithToast } from "../crud";
import { formatDate } from "../format";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton } from "../ui";
import { Countdown, useEnrollmentLabels, WaitlistChip } from "./kit";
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
  const [removing, setRemoving] = useState<WaitlistEntryView | null>(null);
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
            <EmptyNote title={t("console.enrollment.waitlist.empty")}>
              {t("console.enrollment.waitlist.emptyHint")}
            </EmptyNote>
          ) : (
            queued.map((x) => (
              <TeamQueue
                key={x.team.id}
                manage={manage}
                team={x}
                onOffer={(e) => (e.position === 1 ? void offerNow(e) : setSkipping(e))}
                onRemove={setRemoving}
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
        title={t("console.enrollment.waitlist.removeTitle", {
          child: removing?.child.firstName ?? "",
        })}
        tone="danger"
        onOpenChange={(v) => !v && setRemoving(null)}
        onSubmit={(reason) =>
          runWithToast(
            () => remove.mutateAsync({ entryId: removing!.id as WaitlistEntryId, reason }),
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
  onRemove: (e: WaitlistEntryView) => void;
}) {
  const { t: tr } = useI18n();
  const labels = useEnrollmentLabels();
  const [showHistory, setShowHistory] = useState(false);
  const live = t.entries.filter((e) => e.status === "waiting" || e.status === "offered");
  const history = t.entries.filter((e) => e.status !== "waiting" && e.status !== "offered");
  const rows = showHistory ? t.entries : live;
  return (
    <Panel
      action={
        <Chip color={t.free > 0 ? "warning" : "default"} size="sm" variant="soft">
          <Chip.Label>
            {t.free > 0
              ? tr("console.enrollment.waitlist.freePlacesCount", { count: t.free })
              : tr("console.enrollment.waitlist.full")}
          </Chip.Label>
        </Chip>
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
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <caption className="sr-only">
            {tr("console.enrollment.waitlist.caption", { team: t.team.name })}
          </caption>
          <thead>
            <tr className="type-label border-b border-separator text-start text-muted">
              <th className="px-4 py-2 text-start font-normal" scope="col">
                #
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                {tr("console.enrollment.waitlist.child")}
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                {tr("console.enrollment.waitlist.guardian")}
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                {tr("console.enrollment.waitlist.priority")}
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                {tr("console.enrollment.waitlist.joined")}
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                {tr("console.enrollment.waitlist.status")}
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                {tr("console.enrollment.waitlist.offer")}
              </th>
              <th className="px-4 py-2 text-end font-normal" scope="col">
                <span className="sr-only">{tr("console.enrollment.waitlist.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className="border-b border-separator last:border-0">
                <td className="type-data px-4 py-2.5 font-semibold">{e.position ?? "—"}</td>
                <th className="px-2 py-2.5 text-start font-medium" scope="row">
                  {e.child.firstName} {e.child.lastName}
                  <span className="type-small block font-normal text-muted">
                    {tr("console.enrollment.waitlist.age", { age: e.age })}
                  </span>
                </th>
                <td className="px-2 py-2.5">{e.guardianName}</td>
                <td className="px-2 py-2.5">{labels.waitlistPriority(e.priority)}</td>
                <td className="type-data px-2 py-2.5 whitespace-nowrap">
                  {formatDate(e.joinedAt.slice(0, 10))}
                </td>
                <td className="px-2 py-2.5">
                  <WaitlistChip status={e.status} />
                </td>
                <td className="px-2 py-2.5">
                  {e.offer ? <Countdown offer={e.offer} /> : <span className="text-muted">—</span>}
                </td>
                <td className="px-4 py-2.5 text-end whitespace-nowrap">
                  {manage && e.status === "waiting" ? (
                    <Button
                      isDisabled={t.free === 0}
                      size="sm"
                      variant="secondary"
                      onPress={() => onOffer(e)}
                    >
                      {e.position === 1
                        ? tr("console.enrollment.waitlist.offerPlace")
                        : tr("console.enrollment.waitlist.offerOutOfTurn")}
                    </Button>
                  ) : null}
                  {manage && (e.status === "waiting" || e.status === "offered") ? (
                    <Button
                      className="ms-1.5"
                      size="sm"
                      variant="ghost"
                      onPress={() => onRemove(e)}
                    >
                      {tr("console.enrollment.waitlist.remove")}
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
