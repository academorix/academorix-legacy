import type { WaitlistEntryView, WaitlistTeamView } from "@academorix/api";
import {
  useAdminWaitlist,
  useRemoveFromWaitlist,
  useRunWaitlist,
  useSendOffer,
} from "@academorix/api/react";
import { WAITLIST_PRIORITY_LABELS, type WaitlistEntryId } from "@academorix/domain";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";

import { KpiStrip, MetricKpi } from "../analytics";
import { NotePrompt } from "../commerce/kit";
import { errorMessage, ResourcePageHeader, runWithToast } from "../crud";
import { formatDate } from "../format";
import { plural } from "../labels";
import { notify } from "@/components/platform/notify";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton } from "../ui";
import { Countdown, WaitlistChip } from "./kit";

/*
 * /enrollment/waitlist — one queue per team. Places are the team's capacity (further capped
 * by the open registration window); an open offer holds its place. The server's sweep
 * expires unanswered offers and auto-offers freed places to the next child in line — the
 * page's one volt action runs it now. Offering out of turn needs a reason.
 */

export function WaitlistView() {
  const q = useAdminWaitlist();
  const run = useRunWaitlist();
  const offer = useSendOffer();
  const remove = useRemoveFromWaitlist();
  const [removing, setRemoving] = useState<WaitlistEntryView | null>(null);
  const [skipping, setSkipping] = useState<WaitlistEntryView | null>(null);

  const teams = q.data?.teams ?? [];
  const manage = q.data?.can.manage ?? false;
  const waiting = teams.reduce((n, t) => n + t.waiting, 0);
  const openOffers = teams.reduce((n, t) => n + t.openOffers, 0);
  // Only places a waiting child could take — a team with nobody queued isn't a waitlist problem.
  const free = teams.filter((t) => t.waiting > 0).reduce((n, t) => n + t.free, 0);
  const queued = teams.filter((t) => t.entries.length > 0);

  const runNow = async () => {
    try {
      const r = await run.mutateAsync({});
      const parts = [
        r.offered.length ? `${plural(r.offered.length, "place")} offered` : null,
        r.expired.length ? `${plural(r.expired.length, "offer")} expired` : null,
      ].filter(Boolean);
      notify.success(parts.length ? parts.join(" · ") : "Every queue is up to date");
    } catch (e) {
      notify.danger(errorMessage(e));
    }
  };

  const offerNow = (e: WaitlistEntryView, reason?: string) =>
    runWithToast(
      () => offer.mutateAsync({ entryId: e.id as WaitlistEntryId, reason }),
      `Place offered to ${e.child.firstName} — ${e.guardianName} has 72 hours to accept`,
    );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        description="Per-team queues. Siblings of current athletes go first, then returning athletes, then everyone in the order they joined. When a place frees up, the next child gets an offer with a deadline."
        module="M4"
        primary={
          manage
            ? { label: "Run auto-offers", module: "M4", onPress: () => void runNow() }
            : undefined
        }
        status="live"
        title="Waitlist"
      />
      {q.isPending ? (
        <RowsSkeleton label="Loading waitlists" />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <KpiStrip label="Waitlist figures">
            <MetricKpi
              label="Children waiting"
              value={waiting}
              detail={`across ${plural(queued.length, "team")}`}
            />
            <MetricKpi
              label="Open offers"
              value={openOffers}
              detail="each holds a place until answered"
            />
            <MetricKpi
              label="Free places with a queue"
              value={free}
              detail={
                free > 0 && waiting > 0 ? "Run auto-offers to fill them" : "after open offers"
              }
              tone={free > 0 && waiting > 0 ? "warning" : undefined}
            />
          </KpiStrip>
          {queued.length === 0 ? (
            <EmptyNote title="Nobody is waiting">
              Children join a waitlist when a registration is reviewed for a full team.
            </EmptyNote>
          ) : (
            queued.map((t) => (
              <TeamQueue
                key={t.team.id}
                manage={manage}
                team={t}
                onOffer={(e) => (e.position === 1 ? void offerNow(e) : setSkipping(e))}
                onRemove={setRemoving}
              />
            ))
          )}
        </>
      )}
      <NotePrompt
        required
        confirmLabel="Remove from waitlist"
        description="Any open offer is withdrawn and the place goes to the next child."
        isOpen={removing !== null}
        label="Why?"
        title={`Remove ${removing?.child.firstName ?? ""}`}
        tone="danger"
        onOpenChange={(v) => !v && setRemoving(null)}
        onSubmit={(reason) =>
          runWithToast(
            () => remove.mutateAsync({ entryId: removing!.id as WaitlistEntryId, reason }),
            "Removed from the waitlist",
          )
        }
      />
      <NotePrompt
        required
        confirmLabel="Offer the place"
        description={`${skipping?.child.firstName ?? "This child"} is #${skipping?.position ?? "?"} in line. Say why they go before the others — it's kept in the audit log.`}
        isOpen={skipping !== null}
        label="Reason for offering out of turn"
        title="Offer out of turn"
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
  const [showHistory, setShowHistory] = useState(false);
  const live = t.entries.filter((e) => e.status === "waiting" || e.status === "offered");
  const history = t.entries.filter((e) => e.status !== "waiting" && e.status !== "offered");
  const rows = showHistory ? t.entries : live;
  return (
    <Panel
      action={
        <Chip color={t.free > 0 ? "warning" : "default"} size="sm" variant="soft">
          <Chip.Label>{t.free > 0 ? `${plural(t.free, "free place")}` : "Full"}</Chip.Label>
        </Chip>
      }
      bodyClassName="px-0 pb-2"
      description={
        <>
          {t.team.branchName} · <span className="type-data">{t.enrolled}</span> of{" "}
          <span className="type-data">{t.capacity}</span> enrolled
          {t.openOffers ? ` · ${plural(t.openOffers, "place")} held by offers` : ""}
          {t.window
            ? ` · ${t.window.name}${t.window.remaining !== null ? `: ${t.window.remaining} left` : ""}`
            : ""}
        </>
      }
      title={t.team.name}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <caption className="sr-only">{t.team.name} waitlist</caption>
          <thead>
            <tr className="type-label border-b border-separator text-start text-muted">
              <th className="px-4 py-2 text-start font-normal" scope="col">
                #
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                Child
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                Guardian
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                Priority
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                Joined
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                Status
              </th>
              <th className="px-2 py-2 text-start font-normal" scope="col">
                Offer
              </th>
              <th className="px-4 py-2 text-end font-normal" scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className="border-b border-separator last:border-0">
                <td className="type-data px-4 py-2.5 font-semibold">{e.position ?? "—"}</td>
                <th className="px-2 py-2.5 text-start font-medium" scope="row">
                  {e.child.firstName} {e.child.lastName}
                  <span className="type-small block font-normal text-muted">Age {e.age}</span>
                </th>
                <td className="px-2 py-2.5">{e.guardianName}</td>
                <td className="px-2 py-2.5">{WAITLIST_PRIORITY_LABELS[e.priority]}</td>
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
                      {e.position === 1 ? "Offer place" : "Offer out of turn"}
                    </Button>
                  ) : null}
                  {manage && (e.status === "waiting" || e.status === "offered") ? (
                    <Button
                      className="ms-1.5"
                      size="sm"
                      variant="ghost"
                      onPress={() => onRemove(e)}
                    >
                      Remove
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
            {showHistory ? "Hide history" : `Show history (${history.length})`}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}
