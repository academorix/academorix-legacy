import { useT } from "@/lib/i18n";
import { newIdempotencyKey, type AdminSeasonDetail, type RolloverResult } from "@academorix/api";
import type { Id, SeasonStatus } from "@academorix/domain";
import { ArrowLeft, ArrowRight, CircleCheck, CircleInfo, Pencil, Plus } from "@gravity-ui/icons";
import { Button, Chip, Link } from "@heroui/react";
import { useCustomMutation, useUpdate, type HttpError } from "@refinedev/core";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "./analytics";
import { HistoryTab } from "./audit";
import { ConfirmDialog } from "./crud/confirm-dialog";
import { formatDate, formatShortDate, formatTime } from "./format";
import { SportTag } from "./programme";
import { useRolloverPreview, useSeasonDetail } from "./refine";
import {
  PickOne,
  RegistrationChip,
  SEASON_LABEL,
  SeasonChip,
  TRANSITION_VERB,
  ViewOnlyNote,
} from "./structure-kit";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton } from "./ui";
import { PageShell } from "./layout";
import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";

/*
 * Season detail stays a page. Its forms are route drawers over it (routes/seasons.tsx):
 *   windows/new · windows/:windowId   (md)      age-rules/new · age-rules/:ruleId   (sm)
 * Status transitions and the rollover run behind a ConfirmDialog (a confirmation, not a form).
 */

type Window = AdminSeasonDetail["windows"][number];
type Rule = AdminSeasonDetail["ageRules"][number];

const TRANSITION_NOTE: Record<SeasonStatus, string> = {
  upcoming: "",
  active:
    "Registration and scheduling switch to this season. Only one season per organization can be active.",
  closed: "The season's teams are archived and stay readable. This can't be undone.",
  archived: "The season leaves day-to-day views. This can't be undone.",
};

/** Route entry: /seasons/:id. */
export function SeasonDetailPage() {
  const { id } = useParams();
  return <SeasonDetailView key={id} id={id ?? ""} />;
}

export function SeasonDetailView({ id }: { id: string }) {
  const t = useT();
  const q = useSeasonDetail(id);
  const d = q.data;
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<SeasonStatus | null>(null);
  const go = (path: string) => void navigate(`/academy/seasons/${id}/${path}`);
  const editable = d?.canManage && (d.season.status === "upcoming" || d.season.status === "active");

  const back = (
    <Link className="type-small inline-flex items-center gap-1 text-muted" href="/academy/seasons">
      <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />
      Seasons
    </Link>
  );

  if (q.isError)
    return (
      <div className="space-y-4">
        {back}
        <Panel title="Season">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Panel>
      </div>
    );

  return (
    <PageShell
      eyebrow={back}
      variant="document"
      actions={
        d ? (
          d.canManage ? (
            <div className="flex flex-col items-end gap-1.5">
              <div className="flex flex-wrap gap-2">
                {d.transitions.map((t, i) => (
                  <Button
                    key={t.to}
                    isDisabled={t.blockedReason !== null}
                    variant={i === 0 && t.blockedReason === null ? "primary" : "secondary"}
                    onPress={() => setConfirm(t.to)}
                  >
                    {TRANSITION_VERB[t.to]} season
                  </Button>
                ))}
              </div>
              {d.transitions
                .filter((t) => t.blockedReason)
                .map((t) => (
                  <p
                    key={t.to}
                    className="type-small flex max-w-sm items-start gap-1.5 text-end text-muted"
                  >
                    <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                    {t.blockedReason}
                  </p>
                ))}
            </div>
          ) : (
            <ViewOnlyNote />
          )
        ) : null
      }
      description={
        d ? (
          <span className="flex flex-wrap items-center gap-2">
            <SeasonChip status={d.season.status} />
            <span className="type-data">
              {d.organizationName} · {formatDate(d.season.startsOn)} – {formatDate(d.season.endsOn)}{" "}
              · age cut-off {formatDate(d.season.ageCutoff)}
            </span>
          </span>
        ) : (
          t("console.common.loading.season")
        )
      }
      title={d ? `Season ${d.season.name}` : "Season"}
    >
      {d ? (
        <KpiStrip label="Season summary">
          <MetricKpi label="Teams" value={d.teamCount} />
          <MetricKpi label="Athletes enrolled" value={d.athleteCount} />
          <MetricKpi
            detail={<RegistrationChip state={d.registration} />}
            label="Registration windows"
            value={d.windowCount}
          />
          <MetricKpi label="Age rules" value={d.ageRules.length} />
        </KpiStrip>
      ) : (
        <KpiStripSkeleton count={4} label="Season summary" />
      )}

      <Panel
        action={
          editable ? (
            <Button size="sm" variant="secondary" onPress={() => go("windows/new")}>
              <Plus aria-hidden className="size-4" />
              Add window
            </Button>
          ) : null
        }
        bodyClassName="px-0 pb-0"
        description="When registrations are accepted, and how many places each window has."
        title="Registration windows"
      >
        {!d ? (
          <div className="px-4 pb-4">
            <RowsSkeleton rows={3} label={t("console.common.loading.windows")} />
          </div>
        ) : (
          <WindowsTable
            editable={Boolean(editable)}
            windows={d.windows}
            onEdit={(w) => go(`windows/${w.id}`)}
          />
        )}
      </Panel>

      <div className="grid gap-6">
        <Panel
          action={
            editable ? (
              <Button size="sm" variant="secondary" onPress={() => go("age-rules/new")}>
                <Plus aria-hidden className="size-4" />
                Add rule
              </Button>
            ) : null
          }
          bodyClassName="px-0 pb-0"
          description="Age on the cut-off date decides the group: U10 = under 10."
          title="Age cut-off rules"
        >
          {!d ? (
            <div className="px-4 pb-4">
              <RowsSkeleton rows={3} label={t("console.common.loading.ageRules")} />
            </div>
          ) : (
            <RulesTable
              editable={Boolean(editable)}
              rules={d.ageRules}
              onEdit={(r) => go(`age-rules/${r.id}`)}
            />
          )}
        </Panel>

        <Panel bodyClassName="px-0 pb-0" title="Teams">
          {!d ? (
            <div className="px-4 pb-4">
              <RowsSkeleton rows={4} label={t("console.common.loading.teams")} />
            </div>
          ) : d.teams.length === 0 ? (
            <EmptyNote title="No teams in this season">
              Roll teams over from the previous season, or create them in Teams.
            </EmptyNote>
          ) : (
            <ul className="divide-y divide-separator border-t border-separator">
              {d.teams.map(({ team, branchName, athleteCount }) => (
                <li key={team.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <SportTag sportKey={team.sportKey} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{team.name}</span>
                      <span className="type-small text-muted">
                        {team.ageGroup} · {branchName}
                        {team.status === "archived" ? " · Archived" : ""}
                      </span>
                    </span>
                  </span>
                  <span className="type-data text-sm">
                    {athleteCount}/{team.capacity}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {d && d.rolloverTargets.length > 0 ? <RolloverPanel detail={d} /> : null}

      <Panel description="Who changed this season, and when." title="History">
        <HistoryTab id={id} limit={10} targetType="season" />
      </Panel>

      {d ? <TransitionConfirm detail={d} to={confirm} onClose={() => setConfirm(null)} /> : null}
    </PageShell>
  );
}

const when = (iso: string) => `${formatShortDate(iso)} ${formatTime(iso)}`;

const WINDOWS_COLUMNS = (
  editable: boolean,
  onEdit: (w: Window) => void,
): readonly SummaryColumn<Window>[] => [
  {
    id: "window",
    header: "Window",
    cell: (w) => <span className="font-semibold">{w.name}</span>,
  },
  {
    id: "for",
    header: "For",
    cell: (w) =>
      w.scope.kind === "programme" ? (
        <SportTag sportKey={w.scope.sportKey} />
      ) : (
        <span className="text-sm">{w.scopeLabel}</span>
      ),
  },
  {
    id: "opens-closes",
    header: "Opens – closes",
    cell: (w) => (
      <span className="type-data text-sm">
        {when(w.opensAt)} – {when(w.closesAt)}
      </span>
    ),
  },
  {
    id: "places",
    header: "Places",
    cell: (w) => {
      const pct = w.capacity ? Math.min(100, Math.round((w.registered / w.capacity) * 100)) : null;
      return (
        <>
          <span className="type-data text-sm">
            <span className="font-semibold">{w.registered}</span>
            <span className="text-muted">
              {w.capacity !== null ? ` / ${w.capacity}` : " · uncapped"}
            </span>
          </span>
          {pct !== null ? (
            <div
              aria-label={`${w.name} places taken`}
              aria-valuemax={w.capacity ?? 0}
              aria-valuemin={0}
              aria-valuenow={w.registered}
              aria-valuetext={`${w.registered} of ${w.capacity}`}
              className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-surface-secondary"
              role="meter"
            >
              <div
                className={pct >= 100 ? "h-full bg-warning" : "h-full bg-(--mark)"}
                style={{ width: `${pct}%` }}
              />
            </div>
          ) : null}
        </>
      );
    },
  },
  {
    id: "state",
    header: "State",
    cell: (w) => <RegistrationChip state={w.state} />,
  },
  {
    id: "actions",
    header: <span className="sr-only">Actions</span>,
    align: "end",
    cell: (w) =>
      editable ? (
        <Button
          aria-label={`Edit ${w.name}`}
          isIconOnly
          size="sm"
          variant="ghost"
          onPress={() => onEdit(w)}
        >
          <Pencil aria-hidden className="size-4" />
        </Button>
      ) : null,
  },
];

function WindowsTable({
  windows,
  editable,
  onEdit,
}: {
  windows: AdminSeasonDetail["windows"];
  editable: boolean;
  onEdit: (w: Window) => void;
}) {
  if (windows.length === 0) {
    return (
      <EmptyNote title="No registration windows">
        Registration is closed until a window opens.
      </EmptyNote>
    );
  }
  return (
    <SummaryTable
      caption="Registration windows"
      columns={WINDOWS_COLUMNS(editable, onEdit)}
      rows={windows}
      getRowId={(w) => w.id}
      minWidth={720}
      className="px-4"
    />
  );
}

const RULES_COLUMNS = (
  editable: boolean,
  onEdit: (r: Rule) => void,
): readonly SummaryColumn<Rule>[] => [
  {
    id: "group",
    header: "Group",
    cell: (r) => <span className="font-semibold">{r.ageGroup}</span>,
  },
  {
    id: "ages",
    header: "Ages on cut-off",
    cell: (r) => (
      <span className="type-data">
        {r.minAge !== null ? `${r.minAge}–${r.maxAge}` : `up to ${r.maxAge}`}
      </span>
    ),
  },
  {
    id: "cutoff",
    header: "Cut-off",
    cell: (r) => <span className="type-data text-sm">{formatDate(r.cutoff)}</span>,
  },
  {
    id: "eligible",
    header: "Eligible",
    align: "end",
    cell: (r) =>
      r.athletes === 0 ? (
        <span className="text-muted">—</span>
      ) : (
        <span className={r.eligible < r.athletes ? "text-warning" : undefined}>
          {r.eligible}/{r.athletes}
        </span>
      ),
  },
  {
    id: "actions",
    header: <span className="sr-only">Actions</span>,
    align: "end",
    cell: (r) =>
      editable ? (
        <Button
          aria-label={`Edit ${r.ageGroup} rule`}
          isIconOnly
          size="sm"
          variant="ghost"
          onPress={() => onEdit(r)}
        >
          <Pencil aria-hidden className="size-4" />
        </Button>
      ) : null,
  },
];

function RulesTable({
  rules,
  editable,
  onEdit,
}: {
  rules: AdminSeasonDetail["ageRules"];
  editable: boolean;
  onEdit: (r: Rule) => void;
}) {
  if (rules.length === 0) {
    return <EmptyNote title="No age rules">Any age may register.</EmptyNote>;
  }
  return (
    <SummaryTable
      caption="Age cut-off rules"
      columns={RULES_COLUMNS(editable, onEdit)}
      rows={rules}
      getRowId={(r) => r.id}
      minWidth={480}
      className="px-4"
    />
  );
}

function TransitionConfirm({
  detail,
  to,
  onClose,
}: {
  detail: AdminSeasonDetail;
  to: SeasonStatus | null;
  onClose: () => void;
}) {
  const update = useUpdate<{ name: string; status: SeasonStatus }, HttpError>();
  const irreversible = to === "closed" || to === "archived";
  return (
    <ConfirmDialog
      isOpen={to !== null}
      spec={
        to
          ? {
              title: `${TRANSITION_VERB[to]} ${detail.season.name}?`,
              tone: irreversible ? "danger" : "default",
              confirmLabel: `${TRANSITION_VERB[to]} season`,
              body: (
                <span className="space-y-3">
                  <span className="flex items-center gap-2">
                    <SeasonChip status={detail.season.status} />
                    <ArrowRight aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
                    <SeasonChip status={to} />
                  </span>
                  <span className="block">{TRANSITION_NOTE[to]}</span>
                </span>
              ),
            }
          : null
      }
      onConfirm={async () => {
        if (!to) return;
        await update
          .mutateAsync({
            resource: "seasons",
            id: detail.season.id,
            values: { status: to },
            successNotification: (res) => ({
              type: "success",
              message: `${res?.data.name ?? detail.season.name} is now ${SEASON_LABEL(to).toLowerCase()}`,
            }),
          })
          .catch(() => undefined); // the error toast comes from Refine's notification provider
      }}
      onOpenChange={(open) => !open && onClose()}
    />
  );
}

function RolloverPanel({ detail }: { detail: AdminSeasonDetail }) {
  const [targetId, setTargetId] = useState<string>(detail.rolloverTargets[0]!.id);
  const [planned, setPlanned] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const preview = useRolloverPreview(
    planned ? { fromSeasonId: detail.season.id, toSeasonId: targetId as Id<"season"> } : null,
  );
  const roll = useCustomMutation<RolloverResult & { id?: string }, HttpError>();
  // One key per plan: confirming twice (or retrying) replays the same rollover.
  const [rollKey, setRollKey] = useState(newIdempotencyKey);
  const target = detail.rolloverTargets.find((t) => t.id === targetId);
  const creating = preview.data?.items.filter((i) => i.action === "create") ?? [];

  return (
    <Panel
      bodyClassName="px-0 pb-0"
      description="Copies this season's teams into the next one a year older (U10 → U11), keeping sport, level, branch and capacity. Athletes re-register through the new season's windows."
      title="Plan rollover"
    >
      <div className="flex flex-wrap items-end gap-3 px-4 pb-4">
        <PickOne
          className="w-full sm:w-60"
          label="Roll into"
          options={detail.rolloverTargets.map((t) => ({ id: t.id, label: t.name }))}
          value={targetId}
          onChange={(x) => {
            setTargetId(x);
            setPlanned(false);
            setRollKey(newIdempotencyKey());
          }}
        />
        <Button
          isPending={preview.isFetching}
          variant="secondary"
          onPress={() => (planned ? void preview.refetch() : setPlanned(true))}
        >
          Preview plan
        </Button>
      </div>
      {planned ? (
        preview.isError ? (
          <ErrorNote error={preview.error} onRetry={() => void preview.refetch()} />
        ) : !preview.data ? (
          <div className="px-4 pb-4">
            <RowsSkeleton rows={4} label="Planning rollover" />
          </div>
        ) : (
          <>
            <SummaryTable
              caption={`Rollover plan into ${preview.data.to.name}`}
              columns={[
                {
                  id: "from",
                  header: preview.data.from.name,
                  cell: (i) => (
                    <span className="flex items-center gap-2">
                      <SportTag sportKey={i.sportKey} />
                      <span>
                        <span className="block">{i.sourceName}</span>
                        <span className="type-small type-data text-muted">
                          {i.athletes} athletes
                        </span>
                      </span>
                    </span>
                  ),
                },
                {
                  id: "to",
                  header: preview.data.to.name,
                  cell: (i) => (
                    <span>
                      <span className="block font-semibold">{i.name}</span>
                      <span className="type-small text-muted">
                        {i.ageGroup} · <span className="capitalize">{i.level}</span>
                      </span>
                    </span>
                  ),
                },
                {
                  id: "branch",
                  header: "Branch",
                  cell: (i) => <span className="text-sm">{i.branchName}</span>,
                },
                {
                  id: "places",
                  header: "Places",
                  align: "end",
                  cell: (i) => <span className="type-data text-end">{i.capacity}</span>,
                },
                {
                  id: "plan",
                  header: "Plan",
                  cell: (i) =>
                    i.action === "create" ? (
                      <Chip color="success" size="sm" variant="soft">
                        <CircleCheck aria-hidden className="size-3" />
                        <Chip.Label>Create</Chip.Label>
                      </Chip>
                    ) : (
                      <Chip size="sm" variant="soft">
                        <CircleInfo aria-hidden className="size-3" />
                        <Chip.Label>Skip — {i.reason}</Chip.Label>
                      </Chip>
                    ),
                },
              ]}
              rows={preview.data.items}
              getRowId={(i) => i.sourceTeamId}
              minWidth={720}
              className="px-4"
            />
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-separator px-4 py-3">
              {detail.canManage ? (
                <Button
                  isDisabled={creating.length === 0}
                  variant="secondary"
                  onPress={() => setConfirming(true)}
                >
                  Create {creating.length} team{creating.length === 1 ? "" : "s"} in {target?.name}
                </Button>
              ) : (
                <ViewOnlyNote />
              )}
            </div>
          </>
        )
      ) : null}
      <ConfirmDialog
        isOpen={confirming}
        spec={{
          title: "Confirm rollover",
          tone: "default",
          confirmLabel: "Create teams",
          body: (
            <span className="space-y-2">
              <span className="block">
                {creating.length} team{creating.length === 1 ? "" : "s"} will be created in{" "}
                {target?.name}. Running the plan again skips teams that already exist.
              </span>
              <span className="type-small block space-y-0.5">
                {creating.map((i) => (
                  <span key={i.sourceTeamId} className="block">
                    {i.sourceName}{" "}
                    <ArrowRight aria-hidden className="inline size-3 rtl:-scale-x-100" /> {i.name}
                  </span>
                ))}
              </span>
            </span>
          ),
        }}
        onConfirm={async () => {
          await roll
            .mutateAsync({
              url: "seasons/rollover",
              method: "post",
              values: { fromSeasonId: detail.season.id, toSeasonId: targetId },
              meta: { idempotencyKey: rollKey },
              successNotification: (res) => {
                const n = res?.data.created.length ?? 0;
                return {
                  type: "success",
                  message: `${n} team${n === 1 ? "" : "s"} created in ${target?.name}`,
                };
              },
            })
            .catch(() => undefined);
        }}
        onOpenChange={setConfirming}
      />
    </Panel>
  );
}
