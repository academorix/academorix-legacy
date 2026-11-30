import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { notify, ResourceKpis, ToolbarToggle } from "@/components/platform";
import type {
  PathwayBoard,
  ProspectView,
  PromotionCandidate,
  ScoutingOverview,
} from "@academorix/api";
import {
  useAddScoutingNote,
  useInviteProspectToTrial,
  usePathwayBoard,
  usePathways,
  usePromoteAthlete,
  useRecommendForPromotion,
  useSaveProspect,
  useScoutingNotes,
  useScoutingOverview,
  useSetWatchListEntry,
} from "@academorix/api/react";
import {
  PERFORMANCE_TESTS,
  promotionConfidence,
  sport,
  REGISTRY_SPORTS,
  type Id,
  type PromotionCriteria,
  type ScoutingSubject,
  type ScoutingVisibility,
} from "@academorix/domain";
import {
  scoutingNoteForm,
  SCOUTING_NOTE_EMPTY,
  toScoutingNote,
  type ScoutingNoteValues,
} from "@academorix/forms/schemas";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  ArrowUpRightFromSquare,
  CircleCheck,
  CircleExclamation,
  CircleQuestion,
  CircleXmark,
  Clock,
  Eye,
  Lock,
  Plus,
  StarFill,
} from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { StatusChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import { useAllowed } from "../athletes/use-allowed";
import { DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import {
  type BulkAction,
  type FormField,
  type FormValues,
  type ResourceColumn,
  ResourceTable,
  runBulk,
  useResource,
} from "../crud";
import { EnumCombobox } from "../pickers";
import { ReasonDialog } from "../reason-dialog";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { PageShell, PageTabs } from "../layout";
import { NAV } from "../nav";
import { ErrorNote, RowsSkeleton } from "../ui";
import { PickSelect } from "./kit";
import { FromTo } from "../from-to";
import { useNow } from "@/hooks/use-now";
import { academyToday } from "../datetime";

/*
 * Development → Pathways & scouting
 *   /development/pathways                                  stages, promotion candidates · scouting
 *   /development/pathways/:pathwayId/promote/:athleteId    promote into the next stage (drawer flow → transfer)
 *   /development/pathways/prospects/new                    add a prospect (drawer flow)
 *   /development/pathways/notes/new?subject=…              add a scouting note (drawer flow)
 *   /development/pathways/prospects/:prospectId/invite     invite to a trial (→ CRM lead when available)
 *   /development/pathways/subjects/:kind/:id               notes on one player (drawer)
 * Scouting is restricted: never shown to athletes or families; visibility per note.
 */

const testLabel = (k: string) => PERFORMANCE_TESTS[k as keyof typeof PERFORMANCE_TESTS]?.label ?? k;

type Tr = ReturnType<typeof useT>;

const VISIBILITY_LABEL: Record<ScoutingVisibility, AcademorixMessageKey> = {
  private: "console.development.pathways.visibility.private",
  coaches: "console.development.pathways.visibility.coaches",
  panel: "console.development.pathways.visibility.panel",
};

function criteriaText(c: PromotionCriteria, t: Tr): string[] {
  const out: string[] = [];
  if (c.minAge !== undefined)
    out.push(t("console.development.pathways.criteria.age", { age: c.minAge }));
  if (c.minMonthsInStage !== undefined)
    out.push(t("console.development.pathways.criteria.months", { count: c.minMonthsInStage }));
  if (c.minAttendancePct !== undefined)
    out.push(t("console.development.pathways.criteria.attendance", { pct: c.minAttendancePct }));
  for (const x of c.tests ?? [])
    out.push(
      t("console.development.pathways.criteria.test", {
        test: testLabel(x.testKey),
        percentile: x.minPercentile,
      }),
    );
  if (c.minOverall !== undefined)
    out.push(t("console.development.pathways.criteria.overall", { overall: c.minOverall }));
  if (c.coachRecommendation) out.push(t("console.development.pathways.criteria.coach"));
  return out;
}

export function PathwaysView() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "scouting" ? "scouting" : "pathways";
  const navigate = useNavigate();
  const canScout = useAllowed("scouting", "create");
  return (
    <PageShell
      actions={
        tab === "scouting" && canScout ? (
          <Button onPress={() => void navigate("prospects/new")}>
            <Plus aria-hidden className="size-4" />
            {t("console.development.pathways.addProspect")}
          </Button>
        ) : undefined
      }
      description={t("console.development.pathways.description")}
      title={t("console.development.pathways.title")}
      variant="list"
    >
      <PageTabs
        ariaLabel={t("console.development.pathways.views")}
        value={tab}
        onChange={(k) => setParams(k === "scouting" ? { tab: "scouting" } : {}, { replace: true })}
        tabs={[
          { id: "pathways", label: t("console.development.pathways.tabPathways") },
          {
            id: "scouting",
            label: (
              <>
                <Lock aria-hidden className="me-1 size-3.5" />
                {t("console.development.pathways.tabScouting")}
              </>
            ),
          },
        ]}
      >
        <PageTabs.Panel className="pt-4" id="pathways">
          <Pathways />
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="scouting">
          <Scouting />
        </PageTabs.Panel>
      </PageTabs>
    </PageShell>
  );
}

// --- pathways -----------------------------------------------------------------------------------

function Pathways() {
  const t = useT();
  const list = usePathways();
  const [params, setParams] = useSearchParams();
  const id = (params.get("pathway") ?? list.data?.[0]?.id ?? null) as Id<"pathway"> | null;
  const board = usePathwayBoard(id);
  if (list.isError) return <ErrorNote error={list.error} onRetry={() => void list.refetch()} />;
  if (list.isPending)
    return <RowsSkeleton label={t("console.development.pathways.loadingPathways")} rows={5} />;
  return (
    <div className="space-y-5">
      <PickSelect
        label={t("console.development.pathways.pathway")}
        options={list.data.map((p) => ({ id: p.id, label: `${p.name}` }))}
        value={id}
        onChange={(v) => {
          const next = new URLSearchParams(params);
          next.set("pathway", v);
          setParams(next, { replace: true });
        }}
      />
      <PageState
        error={board.error}
        isPending={board.isPending}
        label={t("console.development.pathways.loadingStages")}
        onRetry={() => void board.refetch()}
        rows={6}
      >
        {board.data ? <Board board={board.data} /> : null}
      </PageState>
    </div>
  );
}

function Board({ board }: { board: PathwayBoard }) {
  const t = useT();
  const p = board.pathway;
  const [onlyEligible, setOnlyEligible] = useState(false);
  const rows = board.candidates.filter((c) => !onlyEligible || c.evaluation.eligible);
  return (
    <div className="space-y-5">
      <ol
        aria-label={t("console.development.pathways.stages")}
        className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]"
      >
        {p.stages.map((s, i) => (
          <li key={s.key}>
            <Card className="h-full space-y-2 p-4">
              <p className="type-label text-muted">
                {t("console.development.pathways.stage", { n: i + 1 })}
              </p>
              <p className="font-semibold">{s.label}</p>
              <p className="type-small text-muted">
                {s.teams.length
                  ? s.teams.map((x) => x.name).join(", ")
                  : t("console.development.pathways.noTeamYet")}{" "}
                · {t("console.development.pathways.athleteCount", { count: s.athleteCount })}
              </p>
              {i < p.stages.length - 1 ? (
                <ul className="type-small space-y-0.5">
                  {criteriaText(s.criteria, t).map((c) => (
                    <li key={c}>• {c}</li>
                  ))}
                  {criteriaText(s.criteria, t).length === 0 ? (
                    <li className="text-muted">{t("console.development.pathways.noCriteria")}</li>
                  ) : null}
                </ul>
              ) : (
                <p className="type-small text-muted">
                  {t("console.development.pathways.topStage")}
                </p>
              )}
            </Card>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-heading-sm">{t("console.development.pathways.candidates")}</h2>
        <ToolbarToggle isSelected={onlyEligible} onChange={setOnlyEligible}>
          {t("console.development.pathways.onlyEligible")}
        </ToolbarToggle>
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyState
            title={t("console.development.pathways.noCandidates")}
            why={t("console.development.pathways.noCandidatesBody")}
          />
        </Card>
      ) : (
        <ul className="space-y-2">
          {rows.map((c) => (
            <CandidateRow key={c.athleteId} c={c} canPromote={board.canPromote} pathwayId={p.id} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CandidateRow({
  c,
  canPromote,
  pathwayId,
}: {
  c: PromotionCandidate;
  canPromote: boolean;
  pathwayId: Id<"pathway">;
}) {
  const t = useT();
  const recommend = useRecommendForPromotion();
  const navigate = useNavigate();
  const noTeam = c.toStage.teams.length === 0;
  return (
    <li>
      <Card className="p-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              {c.athleteName}
              <span className="type-small ms-2 font-normal text-muted">
                {c.age} · <FromTo from={c.team.name} to={c.toStage.label} />
              </span>
            </p>
            <ul
              aria-label={t("console.development.pathways.criteria")}
              className="mt-2 flex flex-wrap gap-1.5"
            >
              {c.evaluation.checks.map((k) => (
                <li key={k.key}>
                  {/* No data yet is its own icon, not the same cross as "not met" (S7). */}
                  <StatusChip
                    icon={
                      k.met === true ? CircleCheck : k.met === null ? CircleQuestion : CircleXmark
                    }
                    label={`${k.label}: ${k.detail}`}
                    tone={k.met === true ? "success" : k.met === null ? "default" : "warning"}
                  />
                </li>
              ))}
            </ul>
            <ConfidenceNote evaluation={c.evaluation} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {c.evaluation.eligible ? (
              <StatusChip
                icon={CircleCheck}
                label={t("console.development.pathways.meetsCriteria")}
                tone="success"
              />
            ) : (
              <span className="type-small text-muted tabular-nums">
                {t("console.development.pathways.metCount", {
                  met: c.evaluation.metCount,
                  total: c.evaluation.checks.length,
                })}
              </span>
            )}
            <Button
              isPending={recommend.isPending}
              size="sm"
              variant={c.recommended ? "secondary" : "ghost"}
              onPress={() =>
                void recommend
                  .mutateAsync({ pathwayId, athleteId: c.athleteId, recommended: !c.recommended })
                  .catch((e: unknown) =>
                    notify.danger(
                      e instanceof Error ? e.message : t("console.development.pathways.saveFailed"),
                    ),
                  )
              }
            >
              {c.recommended
                ? t("console.development.pathways.recommended")
                : t("console.development.pathways.recommend")}
            </Button>
            {c.pendingTransfer ? (
              <StatusChip
                icon={Clock}
                label={t("console.development.pathways.transferOpen")}
                tone="default"
              />
            ) : canPromote ? (
              <Button
                isDisabled={noTeam}
                size="sm"
                variant="secondary"
                onPress={() => void navigate(`${pathwayId}/promote/${c.athleteId}`)}
              >
                {noTeam
                  ? t("console.development.pathways.noTeamNext")
                  : t("console.development.pathways.promote")}
              </Button>
            ) : null}
          </div>
        </div>
      </Card>
    </li>
  );
}

type PromoteValues = {
  toTeamId: string | null;
  effectiveOn: string | null;
  overrideReason: string;
};
interface PromoteData {
  candidate: PromotionCandidate;
}

function usePromoteFlow() {
  const t = useT();
  return useMemo(
    () =>
      defineCreateFlow<PromoteValues, PromoteData>({
        id: "development.promote",
        resource: "pathways",
        tier: "drawer",
        module: "M11",
        title: t("console.development.pathways.promoteTitle"),
        description: t("console.development.pathways.promoteDescription"),
        submitLabel: t("console.development.pathways.openTransfer"),
        review: false,
        draft: false,
        initialValues: (d) => ({
          toTeamId: d.candidate.toStage.teams[0]?.id ?? null,
          effectiveOn: academyToday(new Date(Date.now() + 7 * 86_400_000)),
          overrideReason: "",
        }),
        steps: [
          {
            id: "promote",
            title: t("console.development.pathways.promotion"),
            fields: (d) => [
              {
                kind: "select",
                name: "toTeamId",
                label: t("console.development.pathways.teamIn", {
                  stage: d.candidate.toStage.label,
                }),
                required: true,
                options: d.candidate.toStage.teams.map((x) => ({ id: x.id, label: x.name })),
              },
              {
                kind: "date",
                name: "effectiveOn",
                label: t("console.development.pathways.effectiveFrom"),
                required: true,
              },
              ...(d.candidate.evaluation.eligible
                ? []
                : [
                    {
                      kind: "textarea" as const,
                      name: "overrideReason",
                      label: t("console.development.pathways.whyAnyway"),
                      required: true,
                      description: t("console.development.pathways.notMet", {
                        list: d.candidate.evaluation.checks
                          .filter((c) => c.met !== true)
                          .map((c) => c.label)
                          .join(", "),
                      }),
                    },
                  ]),
            ],
          },
        ],
      }),
    [t],
  );
}

export function PromoteRoute() {
  const t = useT();
  const promoteFlow = usePromoteFlow();
  const { pathwayId, athleteId } = useParams();
  const board = usePathwayBoard(pathwayId as Id<"pathway">);
  const promote = usePromoteAthlete();
  const candidate = board.data?.candidates.find((c) => c.athleteId === athleteId);
  const data = useMemo(() => (candidate ? { candidate } : undefined), [candidate]);
  return (
    <CreateFlow
      data={data}
      flow={promoteFlow}
      subtitle={
        candidate
          ? `${candidate.athleteName} · ${candidate.fromStage.label} → ${candidate.toStage.label}`
          : undefined
      }
      onSubmit={async (v: PromoteValues, { idempotencyKey }) => {
        await promote.mutateAsync({
          idempotencyKey,
          pathwayId: pathwayId as Id<"pathway">,
          athleteId: athleteId as Id<"athlete">,
          toTeamId: v.toTeamId as Id<"team">,
          effectiveOn: v.effectiveOn!,
          overrideReason: v.overrideReason.trim() || undefined,
        });
        notify.success(
          candidate
            ? t("console.development.pathways.transferOpened", { name: candidate.athleteName })
            : t("console.development.pathways.transferOpenedGeneric"),
          { description: t("console.development.pathways.approveInTransfers") },
        );
        return { to: `/development/pathways?pathway=${pathwayId}` };
      }}
    />
  );
}

// --- scouting -----------------------------------------------------------------------------------

function Scouting() {
  const t = useT();
  const q = useScoutingOverview();
  return (
    <PageState
      error={q.error}
      isPending={q.isPending}
      label={t("console.development.pathways.loadingScouting")}
      onRetry={() => void q.refetch()}
      rows={6}
    >
      {q.data ? <ScoutingBody o={q.data} query={q} /> : null}
    </PageState>
  );
}

const crmNavLive = () =>
  NAV.some(
    (e) => e.kind === "group" && e.items.some((i) => i.id === "leads" && i.status === "live"),
  );

function Stars({ value }: { value: number | null }) {
  const t = useT();
  if (value === null) return <span className="type-small text-muted">—</span>;
  return (
    <span
      aria-label={t("console.development.pathways.outOf5", { value })}
      className="inline-flex items-center gap-0.5 tabular-nums"
    >
      <StarFill aria-hidden className="size-3.5 text-warning" />
      {value.toFixed(1)}
    </span>
  );
}

const subjectPath = (s: ScoutingSubject) =>
  s.kind === "athlete" ? `subjects/athlete/${s.athleteId}` : `subjects/prospect/${s.prospectId}`;

function useProspectColumns(): readonly ResourceColumn<ProspectView>[] {
  const t = useT();
  return useMemo(
    () => [
      {
        id: "player",
        header: t("console.development.pathways.colPlayer"),
        isPrimary: true,
        minWidth: 200,
        value: (r) => `${r.firstName} ${r.lastName}`,
        cell: (r) => (
          <span>
            <Link
              className="font-semibold hover:underline"
              to={subjectPath({ kind: "prospect", prospectId: r.id })}
            >
              {r.firstName} {r.lastName}
            </Link>
            <span className="type-small block text-muted">
              {sport(r.sportKey).name}
              {r.position ? ` · ${r.position}` : ""}
              {r.age !== null ? ` · ${r.age}` : ""} ·{" "}
              {t("console.development.pathways.noteCount", { count: r.notes })}
            </span>
          </span>
        ),
      },
      {
        id: "club",
        header: t("console.development.pathways.colClub"),
        value: (r) => r.currentClub ?? "—",
      },
      {
        id: "potential",
        header: t("console.development.pathways.colPotential"),
        align: "end",
        value: (r) => r.avgRating ?? 0,
        cell: (r) => <Stars value={r.avgRating} />,
      },
      {
        id: "watchLists",
        header: t("console.development.pathways.watchLists"),
        value: (r) => r.watchLists.join(", ") || "—",
      },
      {
        id: "trial",
        header: t("console.development.pathways.colTrial"),
        minWidth: 140,
        value: (r) =>
          r.invite
            ? t("console.development.pathways.invited")
            : t("console.development.pathways.notInvited"),
        cell: (r) =>
          r.invite ? (
            <span className="flex flex-col items-start gap-1">
              <span className="type-small">
                {r.invite.trialOn
                  ? t("console.development.pathways.invitedOn", {
                      date: formatDate(r.invite.trialOn),
                    })
                  : t("console.development.pathways.invited")}
              </span>
              {r.invite.leadHref ? (
                <Link
                  className="type-small inline-flex items-center gap-1 text-accent hover:underline"
                  to={r.invite.leadHref}
                >
                  {t("console.development.pathways.crmLead")}
                  <ArrowUpRightFromSquare aria-hidden className="size-3 rtl:-scale-x-100" />
                </Link>
              ) : null}
            </span>
          ) : (
            <span className="type-small text-muted">
              {t("console.development.pathways.notInvited")}
            </span>
          ),
      },
    ],
    [t],
  );
}

function ProspectsTable({
  o,
  query,
  navigate,
}: {
  o: ScoutingOverview;
  query: ReturnType<typeof useScoutingOverview>;
  navigate: (path: string) => void;
}) {
  const t = useT();
  const columns = useProspectColumns();
  const list = {
    data: o.prospects,
    isPending: false,
    isError: query.isError,
    error: query.error,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
  const resource = useResource<ProspectView>({
    noun: "prospect",
    plural: "prospects",
    module: "M11",
    list,
  });
  const setEntry = useSetWatchListEntry();
  // Add the selection to one watch list (with an optional shared note). Prospects already on
  // that list are skipped; the server checks the caller may write to it.
  const [watching, setWatching] = useState<readonly ProspectView[] | null>(null);
  const [listId, setListId] = useState<string | null>(null);
  const bulkActions: readonly BulkAction<ProspectView>[] =
    o.can.write && o.watchLists.length > 0
      ? [
          {
            id: "watch",
            label: t("console.development.pathways.addToWatchList"),
            onAction: (picked) => {
              setListId(o.watchLists[0]!.id);
              setWatching(picked);
            },
          },
        ]
      : [];
  const target = o.watchLists.find((w) => w.id === listId) ?? null;

  return (
    <section aria-label={t("console.development.pathways.prospects")} className="space-y-2">
      <ReasonDialog
        confirmLabel={t("console.development.pathways.addToWatchList")}
        extra={
          <EnumCombobox
            label={t("console.development.pathways.watchList")}
            options={o.watchLists.map((w) => ({ id: w.id, label: w.name }))}
            value={listId}
            onChange={setListId}
          />
        }
        isOpen={watching !== null}
        reasonLabel={t("console.development.pathways.watchNote")}
        reasonRequired={false}
        title={t("console.development.pathways.addToWatchListTitle", {
          count: watching?.length ?? 0,
        })}
        tone="default"
        onConfirm={async (note) => {
          if (!watching?.length || !target) return;
          await runBulk(
            t,
            watching,
            (p) =>
              setEntry.mutateAsync({
                watchListId: target.id,
                subject: { kind: "prospect", prospectId: p.id },
                on: true,
                note: note || null,
              }),
            {
              applies: (p) => !p.watchLists.includes(target.name),
              done: (count) =>
                t("console.development.pathways.addedToWatchList", { count, list: target.name }),
            },
          );
        }}
        onOpenChange={(open) => !open && setWatching(null)}
      />
      <h2 className="type-heading-sm">{t("console.development.pathways.prospects")}</h2>
      <ResourceKpis
        label={t("console.kpi.prospects.label")}
        rows={o.prospects}
        items={[
          {
            id: "total",
            label: t("console.kpi.prospects.total"),
            value: (r) => r.length,
          },
          {
            id: "invited",
            label: t("console.kpi.prospects.invited"),
            value: (r) => r.filter((p) => p.invite !== null).length,
          },
          {
            id: "unrated",
            label: t("console.kpi.prospects.unrated"),
            warn: "warning",
            value: (r) => r.filter((p) => p.avgRating === null).length,
          },
          {
            id: "watched",
            label: t("console.kpi.prospects.watched"),
            value: (r) => r.filter((p) => p.watchLists.length > 0).length,
          },
        ]}
      />
      <ResourceTable
        ariaLabel={t("console.development.pathways.prospects")}
        columns={columns}
        csvFilename="prospects"
        empty={{
          title: t("console.empty.prospects.title"),
          description: t("console.empty.prospects.body"),
          pictogram: "athlete",
          action: o.can.write ? (
            <Button size="sm" onPress={() => navigate("prospects/new")}>
              {t("console.empty.prospects.action")}
            </Button>
          ) : undefined,
        }}
        bulkActions={bulkActions}
        getRowId={(r) => r.id}
        resource={resource}
        rowActions={[
          ...(o.can.write
            ? [
                {
                  id: "add-note",
                  label: t("console.development.pathways.addNote"),
                  onAction: (p: ProspectView) => void navigate(`notes/new?prospect=${p.id}`),
                },
              ]
            : []),
          ...(o.can.invite
            ? [
                {
                  id: "invite",
                  label: t("console.development.pathways.inviteTrial"),
                  onAction: (p: ProspectView) => void navigate(`prospects/${p.id}/invite`),
                },
              ]
            : []),
        ]}
      />
    </section>
  );
}

function ScoutingBody({
  o,
  query,
}: {
  o: ScoutingOverview;
  query: ReturnType<typeof useScoutingOverview>;
}) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <div className="space-y-6">
      <p className="type-small flex items-start gap-1.5 text-muted">
        <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {t("console.development.pathways.restricted")}
      </p>
      <ProspectsTable o={o} query={query} navigate={navigate} />
      {!o.crm || !crmNavLive() ? (
        <p className="type-small text-muted">{t("console.development.pathways.crmNote")}</p>
      ) : null}

      <section aria-label={t("console.development.pathways.watchLists")} className="space-y-2">
        <h2 className="type-heading-sm">{t("console.development.pathways.watchLists")}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {o.watchLists.map((w) => (
            <WatchListCard key={w.id} canWrite={o.can.write} w={w} />
          ))}
          {o.watchLists.length === 0 ? (
            <EmptyState
              title={t("console.development.pathways.noWatchLists")}
              why={t("console.development.pathways.noWatchListsWhy")}
            />
          ) : null}
        </div>
      </section>

      <section aria-label={t("console.development.pathways.recentNotes")} className="space-y-2">
        <h2 className="type-heading-sm">{t("console.development.pathways.recentNotes")}</h2>
        <ul className="space-y-2">
          {o.recentNotes.map((n) => (
            <li key={n.id}>
              <Card className="space-y-1 p-4">
                <p className="flex flex-wrap items-center gap-2 type-small">
                  <Link
                    className="font-semibold hover:underline"
                    to={subjectPath(n.subject.subject)}
                  >
                    {n.subject.name}
                  </Link>
                  <span className="type-small text-muted">{n.subject.detail}</span>
                  <Stars value={n.rating} />
                  <Chip size="sm" variant="soft">
                    {n.visibility === "private" ? (
                      <Lock aria-hidden className="size-3" />
                    ) : (
                      <Eye aria-hidden className="size-3" />
                    )}
                    <Chip.Label>{t(VISIBILITY_LABEL[n.visibility])}</Chip.Label>
                  </Chip>
                </p>
                <p className="max-w-prose type-small">{n.body}</p>
                <p className="type-small text-muted">
                  {n.authorName}
                  {n.context ? ` · ${n.context}` : ""} · {formatDate(n.createdAt.slice(0, 10))}
                  {n.tags.length ? ` · ${n.tags.join(", ")}` : ""}
                </p>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function WatchListCard({
  w,
  canWrite,
}: {
  w: ScoutingOverview["watchLists"][number];
  canWrite: boolean;
}) {
  const t = useT();
  const set = useSetWatchListEntry();
  return (
    <Card className="space-y-2 p-4">
      <p className="flex items-center gap-2 font-semibold">
        {w.name}
        <Chip size="sm" variant="soft">
          <Chip.Label>
            {w.visibility === "private"
              ? t("console.development.pathways.private")
              : t("console.development.pathways.sharedCoaches")}
          </Chip.Label>
        </Chip>
      </p>
      <p className="type-small text-muted">
        {w.ownerName}
        {w.sportKey ? ` · ${sport(w.sportKey).name}` : ""}
      </p>
      <ul className="divide-y divide-separator">
        {w.entries.map((e) => (
          <li
            key={JSON.stringify(e.subject.subject)}
            className="flex items-center gap-2 py-1.5 type-small"
          >
            <Link
              className="min-w-0 flex-1 truncate hover:underline"
              to={subjectPath(e.subject.subject)}
            >
              {e.subject.name}
              <span className="type-small ms-2 text-muted">{e.subject.detail}</span>
            </Link>
            <Stars value={e.avgRating} />
            {canWrite ? (
              <Button
                aria-label={t("console.development.pathways.removeFrom", {
                  name: e.subject.name,
                  list: w.name,
                })}
                isPending={set.isPending}
                size="sm"
                variant="ghost"
                onPress={() =>
                  void set
                    .mutateAsync({ watchListId: w.id, subject: e.subject.subject, on: false })
                    .catch((err: unknown) =>
                      notify.danger(
                        err instanceof Error
                          ? err.message
                          : t("console.development.pathways.saveFailed"),
                      ),
                    )
                }
              >
                {t("console.development.pathways.remove")}
              </Button>
            ) : null}
          </li>
        ))}
        {w.entries.length === 0 ? (
          <li>
            <EmptyState
              className="py-4"
              title={t("console.development.pathways.empty")}
              why={t("console.development.pathways.emptyWhy")}
            />
          </li>
        ) : null}
      </ul>
    </Card>
  );
}

// --- one player's notes (drawer) ------------------------------------------------------------------

export function ScoutingSubjectRoute() {
  const t = useT();
  const { kind, id } = useParams();
  const navigate = useNavigate();
  const subject: ScoutingSubject | null =
    kind === "athlete"
      ? { kind: "athlete", athleteId: id as Id<"athlete"> }
      : kind === "prospect"
        ? { kind: "prospect", prospectId: id as Id<"prospect"> }
        : null;
  const q = useScoutingNotes(subject);
  const name = q.data?.[0]?.subject.name ?? t("console.development.pathways.scoutingNotes");
  return (
    <RouteDrawer
      kind="scouting-notes"
      ariaLabel={t("console.development.pathways.scoutingNotes")}
      size="lg"
    >
      <ResourceDrawer
        cancelLabel={t("console.development.pathways.close")}
        primary={{
          label: t("console.development.pathways.addNote"),
          access: { resource: "scouting", action: "create" },
          onPress: () =>
            void navigate(
              `/development/pathways/notes/new?${kind === "athlete" ? "athlete" : "prospect"}=${id}`,
            ),
        }}
        subtitle={q.data?.[0]?.subject.detail}
        title={name}
      >
        <PageState
          error={q.error}
          isPending={q.isPending}
          label={t("console.development.pathways.loadingNotes")}
          onRetry={() => void q.refetch()}
        >
          {q.data ? (
            q.data.length === 0 ? (
              <EmptyState
                title={t("console.development.pathways.noNotes")}
                why={t("console.development.pathways.noNotesWhy")}
              />
            ) : (
              <div className="space-y-4">
                {q.data.map((n) => (
                  <DrawerSection
                    key={n.id}
                    title={`${n.authorName} · ${formatDate(n.createdAt.slice(0, 10))}`}
                  >
                    <p className="flex flex-wrap items-center gap-2">
                      <Stars value={n.rating} />
                      <Chip size="sm" variant="soft">
                        <Chip.Label>{t(VISIBILITY_LABEL[n.visibility])}</Chip.Label>
                      </Chip>
                      {n.context ? (
                        <span className="type-small text-muted">{n.context}</span>
                      ) : null}
                    </p>
                    <p className={clsx("max-w-prose type-small whitespace-pre-line")}>{n.body}</p>
                    {n.tags.length ? (
                      <p className="type-small text-muted">{n.tags.join(", ")}</p>
                    ) : null}
                  </DrawerSection>
                ))}
              </div>
            )
          ) : null}
        </PageState>
      </ResourceDrawer>
    </RouteDrawer>
  );
}

// --- add a note (drawer flow; fields from @academorix/forms) --------------------------------------

type NoteValues = ScoutingNoteValues & { subject: string | null };
interface NoteData {
  subjects: readonly { id: string; label: string }[];
  isPanel: boolean;
  preset: string | null;
}

function useNoteFlow() {
  const t = useT();
  return useMemo(
    () =>
      defineCreateFlow<NoteValues, NoteData>({
        id: "development.scouting-note",
        resource: "scouting",
        tier: "drawer",
        module: "M11",
        title: t("console.development.pathways.addScoutingNote"),
        description: t("console.development.pathways.noteDescription"),
        submitLabel: t("console.development.pathways.saveNote"),
        review: false,
        draft: false,
        initialValues: (d) => ({ ...SCOUTING_NOTE_EMPTY, subject: d.preset }),
        steps: [
          {
            id: "note",
            title: t("console.development.pathways.note"),
            fields: (d) => [
              {
                kind: "select",
                name: "subject",
                label: t("console.development.pathways.colPlayer"),
                required: true,
                options: d.subjects,
              },
              // The note fields + rules are @academorix/forms' `scoutingNoteForm` (same as mobile).
              ...(scoutingNoteForm.fieldsFor({
                isPanel: d.isPanel,
              }) as unknown as readonly FormField<FormValues>[]),
            ],
            validate: (v, d) => {
              const { subject: _subject, ...note } = v;
              return scoutingNoteForm.validate(note, { isPanel: d.isPanel });
            },
          },
        ],
      }),
    [t],
  );
}

export function ScoutingNoteRoute() {
  const t = useT();
  const noteFlow = useNoteFlow();
  const o = useScoutingOverview();
  const add = useAddScoutingNote();
  const [params] = useSearchParams();
  const data = useMemo((): NoteData | undefined => {
    if (!o.data) return undefined;
    const subjects = [
      ...o.data.prospects.map((p) => ({
        id: `prospect:${p.id}`,
        label: `${p.firstName} ${p.lastName} · ${p.currentClub ?? t("console.development.pathways.prospectWord")}`,
      })),
      ...o.data.watchLists
        .flatMap((w) => w.entries)
        .filter((e) => e.subject.subject.kind === "athlete")
        .map((e) => ({
          id: `athlete:${(e.subject.subject as { athleteId: string }).athleteId}`,
          label: `${e.subject.name} · ${e.subject.detail}`,
        })),
    ];
    const athlete = params.get("athlete");
    const prospect = params.get("prospect");
    const preset = athlete ? `athlete:${athlete}` : prospect ? `prospect:${prospect}` : null;
    if (athlete && !subjects.some((s) => s.id === preset))
      subjects.push({ id: preset!, label: t("console.development.pathways.thisAthlete") });
    return {
      subjects: [...new Map(subjects.map((s) => [s.id, s])).values()],
      isPanel: o.data.can.panel,
      preset,
    };
  }, [o.data, params, t]);
  return (
    <CreateFlow
      data={data}
      flow={noteFlow}
      onSubmit={async (v: NoteValues, { idempotencyKey }) => {
        const [kind, id] = (v.subject ?? "").split(":");
        const subject: ScoutingSubject =
          kind === "athlete"
            ? { kind: "athlete", athleteId: id as Id<"athlete"> }
            : { kind: "prospect", prospectId: id as Id<"prospect"> };
        await add.mutateAsync({ idempotencyKey, subject, ...toScoutingNote(v) });
        notify.success(t("console.development.pathways.noteSaved"));
        return { to: "/development/pathways?tab=scouting" };
      }}
    />
  );
}

// --- prospects + trial invites ---------------------------------------------------------------------

type ProspectValues = {
  firstName: string;
  lastName: string;
  birthYear: string;
  sportKey: string | null;
  currentClub: string;
  position: string;
  contactName: string;
  contactEmail: string;
};

function useProspectFlow() {
  const t = useT();
  return useMemo(
    () =>
      defineCreateFlow<ProspectValues, { thisYear: number }>({
        id: "development.prospect",
        resource: "scouting",
        tier: "drawer",
        module: "M11",
        title: t("console.development.pathways.addProspect"),
        description: t("console.development.pathways.prospectDescription"),
        submitLabel: t("console.development.pathways.saveProspect"),
        review: false,
        draft: false,
        initialValues: () => ({
          firstName: "",
          lastName: "",
          birthYear: "",
          sportKey: "football",
          currentClub: "",
          position: "",
          contactName: "",
          contactEmail: "",
        }),
        steps: [
          {
            id: "prospect",
            title: t("console.development.pathways.prospect"),
            fields: (d) => [
              {
                kind: "text",
                name: "firstName",
                label: t("console.development.pathways.firstName"),
                required: true,
              },
              {
                kind: "text",
                name: "lastName",
                label: t("console.development.pathways.lastName"),
                required: true,
              },
              {
                kind: "text",
                name: "birthYear",
                label: t("console.development.pathways.birthYear"),
                placeholder: String(d.thisYear - 10),
                validate: (v) =>
                  typeof v === "string" &&
                  v &&
                  (!/^\d{4}$/.test(v) || Number(v) > d.thisYear - 3 || Number(v) < d.thisYear - 30)
                    ? t("console.development.pathways.birthYearError")
                    : null,
              },
              {
                kind: "select",
                name: "sportKey",
                label: t("console.development.pathways.sport"),
                required: true,
                options: REGISTRY_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
              },
              {
                kind: "text",
                name: "currentClub",
                label: t("console.development.pathways.currentClub"),
              },
              { kind: "text", name: "position", label: t("console.development.pathways.position") },
              {
                kind: "text",
                name: "contactName",
                label: t("console.development.pathways.guardianName"),
                description: t("console.development.pathways.guardianNameHint"),
              },
              {
                kind: "email",
                name: "contactEmail",
                label: t("console.development.pathways.guardianEmail"),
              },
            ],
          },
        ],
      }),
    [t],
  );
}

export function ProspectCreateRoute() {
  const openedAt = useNow();
  const t = useT();
  const prospectFlow = useProspectFlow();
  const save = useSaveProspect();
  const data = useMemo(() => ({ thisYear: new Date(openedAt).getFullYear() }), [openedAt]);
  return (
    <CreateFlow
      data={data}
      flow={prospectFlow}
      onSubmit={async (v: ProspectValues, { idempotencyKey }) => {
        const p = await save.mutateAsync({
          idempotencyKey,
          firstName: v.firstName,
          lastName: v.lastName,
          birthYear: v.birthYear ? Number(v.birthYear) : null,
          sportKey: (v.sportKey ?? "football") as never,
          currentClub: v.currentClub || null,
          position: v.position || null,
          contactName: v.contactName || null,
          contactEmail: v.contactEmail || null,
        });
        notify.success(
          t("console.development.pathways.prospectAdded", { name: `${p.firstName} ${p.lastName}` }),
        );
        return { to: "/development/pathways?tab=scouting" };
      }}
    />
  );
}

type InviteValues = { trialOn: string | null };

function useInviteFlow() {
  const t = useT();
  return useMemo(
    () =>
      defineCreateFlow<InviteValues, { name: string; contact: string | null; today: string }>({
        id: "development.trial-invite",
        resource: "scouting",
        tier: "drawer",
        module: "M11",
        title: t("console.development.pathways.inviteTitle"),
        description: t("console.development.pathways.inviteDescription"),
        submitLabel: t("console.development.pathways.sendInvite"),
        review: false,
        draft: false,
        initialValues: () => ({ trialOn: null }),
        steps: [
          {
            id: "invite",
            title: t("console.development.pathways.colTrial"),
            fields: (d) => [
              {
                kind: "date",
                name: "trialOn",
                label: t("console.development.pathways.trialDate"),
                description: d.contact
                  ? t("console.development.pathways.inviteGoesTo", { contact: d.contact })
                  : t("console.development.pathways.addGuardianEmail"),
                validate: (v) =>
                  typeof v === "string" && v < d.today
                    ? t("console.development.pathways.pickFuture")
                    : null,
              },
            ],
          },
        ],
      }),
    [t],
  );
}

export function TrialInviteRoute() {
  const openedAt = useNow();
  const t = useT();
  const inviteFlow = useInviteFlow();
  const { prospectId } = useParams();
  const o = useScoutingOverview();
  const invite = useInviteProspectToTrial();
  const p = o.data?.prospects.find((x) => x.id === prospectId);
  const data = useMemo(
    () =>
      p
        ? {
            name: `${p.firstName} ${p.lastName}`,
            contact: p.contactEmail,
            today: academyToday(new Date(openedAt)),
          }
        : undefined,
    [openedAt, p],
  );
  return (
    <CreateFlow
      data={data}
      flow={inviteFlow}
      subtitle={data?.name}
      onSubmit={async (v: InviteValues, { idempotencyKey }) => {
        const out = await invite.mutateAsync({
          idempotencyKey,
          prospectId: prospectId as Id<"prospect">,
          trialOn: v.trialOn,
        });
        notify.success(t("console.development.pathways.invitedToast", { name: out.firstName }), {
          description: out.invite?.leadHref
            ? t("console.development.pathways.leadCreated")
            : undefined,
        });
        return { to: "/development/pathways?tab=scouting" };
      }}
    />
  );
}

const CONFIDENCE_STYLE = {
  high: { tone: "success", icon: CircleCheck },
  medium: { tone: "warning", icon: CircleExclamation },
  low: { tone: "default", icon: CircleQuestion },
} as const;

/** Plan §32: a recommendation says how sure it is and why (which criteria still lack data). */
function ConfidenceNote({ evaluation }: { evaluation: Parameters<typeof promotionConfidence>[0] }) {
  const t = useT();
  const c = promotionConfidence(evaluation);
  if (c.total === 0) return null;
  return (
    <p className="type-small mt-2 flex flex-wrap items-center gap-2 text-muted">
      <StatusChip
        {...CONFIDENCE_STYLE[c.level]}
        label={t(`console.development.pathways.confidence.${c.level}`)}
      />
      <span>
        {c.missing.length === 0
          ? t("console.development.pathways.confidence.allData")
          : t("console.development.pathways.confidence.missing", {
              evidence: c.evidence,
              total: c.total,
              list: c.missing.join(", "),
            })}
      </span>
    </p>
  );
}
