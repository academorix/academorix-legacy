import { EmptyState } from "@/components/platform/empty-state";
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
import { summariseRollover } from "./season-rollover-model";
import {
  PickOne,
  RegistrationChip,
  seasonLabelKey,
  SeasonChip,
  ViewOnlyNote,
} from "./structure-kit";
import { ErrorNote, Panel, RowsSkeleton } from "./ui";
import { PageShell } from "./layout";
import { FillMeter } from "@/components/platform/fill-meter";
import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";

/*
 * Season detail stays a page. Its forms are route drawers over it (routes/seasons.tsx):
 *   windows/new · windows/:windowId   (md)      age-rules/new · age-rules/:ruleId   (sm)
 * Status transitions and the rollover run behind a ConfirmDialog (a confirmation, not a form).
 */

type Window = AdminSeasonDetail["windows"][number];
type Rule = AdminSeasonDetail["ageRules"][number];

const ACTION_KEY = {
  upcoming: "console.seasonDetail.action.upcoming",
  active: "console.seasonDetail.action.active",
  closed: "console.seasonDetail.action.closed",
  archived: "console.seasonDetail.action.archived",
} as const;
const TITLE_KEY = {
  upcoming: "console.seasonDetail.title.upcoming",
  active: "console.seasonDetail.title.active",
  closed: "console.seasonDetail.title.closed",
  archived: "console.seasonDetail.title.archived",
} as const;
const NOTE_KEY = {
  upcoming: null,
  active: "console.seasonDetail.note.active",
  closed: "console.seasonDetail.note.closed",
  archived: "console.seasonDetail.note.archived",
} as const;
type Translate = ReturnType<typeof useT>;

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
      {t("console.settings.specs.seasons.manageTitle")}
    </Link>
  );

  if (q.isError)
    return (
      <div className="space-y-4">
        {back}
        <Panel title={t("console.athletes.rosters.season")}>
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
                {d.transitions.map((tr, i) => (
                  <Button
                    key={tr.to}
                    isDisabled={tr.blockedReason !== null}
                    variant={i === 0 && tr.blockedReason === null ? "primary" : "secondary"}
                    onPress={() => setConfirm(tr.to)}
                  >
                    {t(ACTION_KEY[tr.to])}
                  </Button>
                ))}
              </div>
              {d.transitions
                .filter((tr) => tr.blockedReason)
                .map((tr) => (
                  <p
                    key={tr.to}
                    className="type-small flex max-w-sm items-start gap-1.5 text-end text-muted"
                  >
                    <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                    {tr.blockedReason}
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
              · {t("console.seasonDetail.ageCutoffOn", { date: formatDate(d.season.ageCutoff) })}
            </span>
          </span>
        ) : (
          t("console.common.loading.season")
        )
      }
      title={
        d
          ? t("console.seasonDetail.seasonTitle", { name: d.season.name })
          : t("console.athletes.rosters.season")
      }
    >
      {d ? (
        <KpiStrip label={t("console.seasonDetail.seasonSummary")}>
          <MetricKpi label={t("console.analytics.coach.teams")} value={d.teamCount} />
          <MetricKpi label={t("console.seasonDetail.athletesEnrolled")} value={d.athleteCount} />
          <MetricKpi
            detail={<RegistrationChip state={d.registration} />}
            label={t("console.flows.m1.registrationWindows")}
            value={d.windowCount}
          />
          <MetricKpi label={t("console.flows.m1.ageRules")} value={d.ageRules.length} />
        </KpiStrip>
      ) : (
        <KpiStripSkeleton count={4} label={t("console.seasonDetail.seasonSummary")} />
      )}

      <Panel
        action={
          editable ? (
            <Button size="sm" variant="secondary" onPress={() => go("windows/new")}>
              <Plus aria-hidden className="size-4" />
              {t("console.flows.m1.addWindow")}
            </Button>
          ) : null
        }
        bodyClassName="px-0 pb-0"
        description={t("console.seasonDetail.whenRegistrationsAreAcceptedAnd")}
        title={t("console.flows.m1.registrationWindows")}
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
                {t("console.care.safety.settings.addRule")}
              </Button>
            ) : null
          }
          bodyClassName="px-0 pb-0"
          description={t("console.seasonDetail.ageOnTheCutOff")}
          title={t("console.seasonDetail.ageCutOffRules")}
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

        <Panel bodyClassName="px-0 pb-0" title={t("console.analytics.coach.teams")}>
          {!d ? (
            <div className="px-4 pb-4">
              <RowsSkeleton rows={4} label={t("console.common.loading.teams")} />
            </div>
          ) : d.teams.length === 0 ? (
            <EmptyState
              title={t("console.seasonDetail.noTeamsInThisSeason")}
              why={t("console.seasonDetail.rollTeamsOverFromThe")}
            />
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
                        {team.status === "archived"
                          ? ` · ${t("console.athletes.status.archived")}`
                          : ""}
                      </span>
                    </span>
                  </span>
                  <span className="type-data type-small">
                    {athleteCount}/{team.capacity}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {d && d.rolloverTargets.length > 0 ? <RolloverPanel detail={d} /> : null}

      <Panel
        description={t("console.seasonDetail.whoChangedThisSeasonAnd")}
        title={t("console.athletes.profile.tab.history")}
      >
        <HistoryTab id={id} limit={10} targetType="season" />
      </Panel>

      {d ? <TransitionConfirm detail={d} to={confirm} onClose={() => setConfirm(null)} /> : null}
    </PageShell>
  );
}

const when = (iso: string) => `${formatShortDate(iso)} ${formatTime(iso)}`;

const WINDOWS_COLUMNS = (
  t: Translate,
  editable: boolean,
  onEdit: (w: Window) => void,
): readonly SummaryColumn<Window>[] => [
  {
    id: "window",
    header: t("console.seasonDetail.window"),
    cell: (w) => <span className="font-semibold">{w.name}</span>,
  },
  {
    id: "for",
    header: t("support.grant.duration"),
    cell: (w) =>
      w.scope.kind === "programme" ? (
        <SportTag sportKey={w.scope.sportKey} />
      ) : (
        <span className="type-small">{w.scopeLabel}</span>
      ),
  },
  {
    id: "opens-closes",
    header: t("console.seasonDetail.opensCloses"),
    cell: (w) => (
      <span className="type-data type-small">
        {when(w.opensAt)} – {when(w.closesAt)}
      </span>
    ),
  },
  {
    id: "places",
    header: t("console.enrollment.trials.places"),
    cell: (w) => {
      const pct = w.capacity ? Math.min(100, Math.round((w.registered / w.capacity) * 100)) : null;
      return (
        <>
          <span className="type-data type-small">
            <span className="font-semibold">{w.registered}</span>
            <span className="text-muted">
              {w.capacity !== null ? ` / ${w.capacity}` : ` · ${t("console.flows.m1.uncapped")}`}
            </span>
          </span>
          {pct !== null ? (
            <FillMeter
              className="mt-1 w-28"
              label={t("console.seasonDetail.placesTaken", { name: w.name })}
              max={w.capacity ?? 0}
              tone={pct >= 100 ? "warning" : "mark"}
              value={w.registered}
              valueText={t("console.seasonDetail.ofCapacity", {
                registered: w.registered,
                capacity: w.capacity ?? 0,
              })}
            />
          ) : null}
        </>
      );
    },
  },
  {
    id: "state",
    header: t("marketing.campaign.state"),
    cell: (w) => <RegistrationChip state={w.state} />,
  },
  {
    id: "actions",
    header: <span className="sr-only">{t("console.table.actions")}</span>,
    align: "end",
    cell: (w) =>
      editable ? (
        <Button
          aria-label={t("console.seasons.editName", { name: w.name })}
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
  const t = useT();
  if (windows.length === 0) {
    return (
      <EmptyState
        title={t("console.seasonDetail.noRegistrationWindows")}
        why={t("console.seasonDetail.registrationIsClosedUntilA")}
      />
    );
  }
  return (
    <SummaryTable
      caption={t("console.flows.m1.registrationWindows")}
      columns={WINDOWS_COLUMNS(t, editable, onEdit)}
      rows={windows}
      getRowId={(w) => w.id}
      minWidth={720}
      className="px-4"
    />
  );
}

const RULES_COLUMNS = (
  t: Translate,
  editable: boolean,
  onEdit: (r: Rule) => void,
): readonly SummaryColumn<Rule>[] => [
  {
    id: "group",
    header: t("mobile.sport.terms.tennis.squad"),
    cell: (r) => <span className="font-semibold">{r.ageGroup}</span>,
  },
  {
    id: "ages",
    header: t("console.seasonDetail.agesOnCutOff"),
    cell: (r) => (
      <span className="type-data">
        {r.minAge !== null
          ? `${r.minAge}–${r.maxAge}`
          : t("console.flows.m1.upTo", { max: r.maxAge })}
      </span>
    ),
  },
  {
    id: "cutoff",
    header: t("console.seasonDetail.cutOff"),
    cell: (r) => <span className="type-data type-small">{formatDate(r.cutoff)}</span>,
  },
  {
    id: "eligible",
    header: t("console.athletes.eligibility.eligible"),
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
    header: <span className="sr-only">{t("console.table.actions")}</span>,
    align: "end",
    cell: (r) =>
      editable ? (
        <Button
          aria-label={t("console.seasonDetail.editRule", { group: r.ageGroup })}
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
  const t = useT();
  if (rules.length === 0) {
    return (
      <EmptyState
        title={t("console.seasonDetail.noAgeRules")}
        why={t("console.seasonDetail.anyAgeMayRegister")}
      />
    );
  }
  return (
    <SummaryTable
      caption={t("console.seasonDetail.ageCutOffRules")}
      columns={RULES_COLUMNS(t, editable, onEdit)}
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
  const t = useT();
  const update = useUpdate<{ name: string; status: SeasonStatus }, HttpError>();
  const irreversible = to === "closed" || to === "archived";
  return (
    <ConfirmDialog
      isOpen={to !== null}
      spec={
        to
          ? {
              title: t(TITLE_KEY[to], { name: detail.season.name }),
              tone: irreversible ? "danger" : "default",
              confirmLabel: t(ACTION_KEY[to]),
              body: (
                <span className="space-y-3">
                  <span className="flex items-center gap-2">
                    <SeasonChip status={detail.season.status} />
                    <ArrowRight aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
                    <SeasonChip status={to} />
                  </span>
                  <span className="block">{NOTE_KEY[to] ? t(NOTE_KEY[to]) : null}</span>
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
              message: t("console.seasonDetail.nowStatus", {
                name: res?.data.name ?? detail.season.name,
                status: t(seasonLabelKey(to)).toLowerCase(),
              }),
            }),
          })
          .catch(() => undefined); // the error toast comes from Refine's notification provider
      }}
      onOpenChange={(open) => !open && onClose()}
    />
  );
}

function RolloverPanel({ detail }: { detail: AdminSeasonDetail }) {
  const t = useT();
  const [targetId, setTargetId] = useState<string>(detail.rolloverTargets[0]!.id);
  const [planned, setPlanned] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const preview = useRolloverPreview(
    planned ? { fromSeasonId: detail.season.id, toSeasonId: targetId as Id<"season"> } : null,
  );
  const roll = useCustomMutation<RolloverResult & { id?: string }, HttpError>();
  // One key per plan: confirming twice (or retrying) replays the same rollover.
  const [rollKey, setRollKey] = useState(newIdempotencyKey);
  const target = detail.rolloverTargets.find((x) => x.id === targetId);
  const creating = preview.data?.items.filter((i) => i.action === "create") ?? [];
  // Athletes on the teams being created; eligible ones get a placement on the new team.
  const summary = summariseRollover(preview.data?.items ?? []);
  const athletesToMove = summary.athletesMoving;

  return (
    <Panel
      bodyClassName="px-0 pb-0"
      description={t("console.seasonDetail.copiesThisSeasonSTeams")}
      title={t("console.seasonDetail.planRollover")}
    >
      <div className="flex flex-wrap items-end gap-3 px-4 pb-4">
        <PickOne
          className="w-full sm:w-60"
          label={t("console.seasonDetail.rollInto")}
          options={detail.rolloverTargets.map((x) => ({ id: x.id, label: x.name }))}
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
          {t("console.seasonDetail.previewPlan")}
        </Button>
      </div>
      {planned ? (
        preview.isError ? (
          <ErrorNote error={preview.error} onRetry={() => void preview.refetch()} />
        ) : !preview.data ? (
          <div className="px-4 pb-4">
            <RowsSkeleton rows={4} label={t("console.seasonDetail.planningRollover")} />
          </div>
        ) : (
          <>
            <SummaryTable
              caption={t("console.seasonDetail.rolloverInto", { name: preview.data.to.name })}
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
                          {t("console.seasonDetail.athletesCount", { count: i.athletes })}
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
                  header: t("console.analytics.branches.branch"),
                  cell: (i) => <span className="type-small">{i.branchName}</span>,
                },
                {
                  id: "places",
                  header: t("console.enrollment.trials.places"),
                  align: "end",
                  cell: (i) => <span className="type-data text-end">{i.capacity}</span>,
                },
                {
                  id: "plan",
                  header: t("console.plan.page.title"),
                  cell: (i) =>
                    i.action === "create" ? (
                      <Chip color="success" size="sm" variant="soft">
                        <CircleCheck aria-hidden className="size-3" />
                        <Chip.Label>{t("console.palette.create")}</Chip.Label>
                      </Chip>
                    ) : (
                      <Chip size="sm" variant="soft">
                        <CircleInfo aria-hidden className="size-3" />
                        <Chip.Label>
                          {t("console.seasonDetail.skipReason", { reason: i.reason })}
                        </Chip.Label>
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
                  {t("console.seasonDetail.createTeamsIn", {
                    count: creating.length,
                    target: target?.name ?? "",
                  })}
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
          title: t("console.seasonDetail.confirmRollover"),
          tone: "default",
          confirmLabel: t("console.seasonDetail.createTeams"),
          body: (
            <span className="space-y-2">
              <span className="block">
                {t("console.seasonDetail.willBeCreated", {
                  count: creating.length,
                  target: target?.name ?? "",
                })}
              </span>
              {athletesToMove > 0 ? (
                <span className="block">
                  {t("console.seasonDetail.athletesWillMove", { count: athletesToMove })}
                </span>
              ) : null}
              {summary.skipped > 0 ? (
                <span className="block">
                  {t("console.academy.r181.rollover.staying", {
                    teams: summary.skipped,
                    athletes: summary.athletesStaying,
                  })}
                </span>
              ) : null}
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
                  message: t("console.seasonDetail.teamsCreatedIn", {
                    count: n,
                    target: target?.name ?? "",
                  }),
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
