import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import type { PbSuggestionView, TeamTestBoard, TestSessionDetail } from "@academorix/api";
import {
  useAdminTeams,
  useAthletePerformance,
  useDecidePbSuggestion,
  useFlag,
  useNormTable,
  usePbSuggestions,
  useRecordTestResults,
  useSaveNormTable,
  useTeamTestBoard,
  useTestSession,
  useTestSessions,
} from "@academorix/api/react";
import {
  formatTestValue,
  parseTestValue,
  PERFORMANCE_TESTS,
  sport,
  validateTestValue,
  type Id,
  type NormRow,
  type PerformanceTestKey,
} from "@academorix/domain";
import { CircleCheck, CircleXmark, Plus } from "@gravity-ui/icons";
import { Button, Card, Chip, Input, Table, TextField } from "@heroui/react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { useHolds } from "@/functions/access.function";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate, formatNumber } from "../format";
import { PageShell, PageTabs } from "../layout";
import { notify } from "@/components/platform/notify";
import { SummaryTable } from "@/components/platform/summary-table";
import { entryKey } from "../inventory/stocktake-model";
import { ErrorNote, RowsSkeleton } from "../ui";
import { TeamCombobox, type TeamPickerTeam } from "../pickers";
import { BandChip, PickSelect, Sparkline, TrendMark } from "./kit";
import { GradingHistory } from "./gradings-view";
import { FromTo } from "../from-to";
import {
  ConfirmDialog,
  type ResourceColumn,
  ResourceTable,
  useParamPatch,
  useResource,
} from "../crud";
import {
  draftFromRows,
  draftKey,
  NORM_ANCHORS,
  rowsFromDraft,
  type NormAnchor,
  type NormDraft,
} from "./norm-draft";
import { useNow } from "@/hooks/use-now";
import { academyToday } from "../datetime";

/*
 * Development → Performance tests
 *   /development/performance                     team board · sessions · PB approvals · norms
 *   /development/performance/record              bulk results entry (focus flow: session → grid)
 *   /development/performance/sessions/:id        a session's results (drawer)
 *   /development/performance/athletes/:id        one athlete: trend + history per test (drawer)
 * Batteries come from `sport(key).performance`; PBs become card suggestions the coach approves.
 */

type Tab = "board" | "sessions" | "approvals" | "norms";

export function PerformanceView() {
  const t = useT();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const teams = useAdminTeams();
  const teamOptions = useMemo(
    () =>
      (teams.data ?? []).map((r) => ({
        id: r.team.id,
        name: r.team.name,
        sportKey: r.team.sportKey,
        ageGroup: r.team.ageGroup,
      })),
    [teams.data],
  );
  const teamId = (params.get("team") ?? teamOptions[0]?.id ?? null) as Id<"team"> | null;
  const tab = (params.get("tab") as Tab | null) ?? "board";
  const set = useParamPatch(false);
  const pending = usePbSuggestions({ status: "pending" });
  const canRecord = useHolds()("development.tests.record");
  // Skills challenges (AI scope wave 2): the coach's challenges, behind `video.skillsChallenges`.
  const skills = useFlag("video.skillsChallenges") === true;

  return (
    <PageShell
      actions={
        canRecord ? (
          <>
            {skills ? (
              <Button
                variant="secondary"
                onPress={() => void navigate(`../skills${teamId ? `?team=${teamId}` : ""}`)}
              >
                {t("console.skills.link")}
              </Button>
            ) : null}
            <Button onPress={() => void navigate(`record${teamId ? `?team=${teamId}` : ""}`)}>
              <Plus aria-hidden className="size-4" />
              {t("console.development.performance.recordResults")}
            </Button>
          </>
        ) : undefined
      }
      description={t("console.development.performance.description")}
      title={t("console.development.performance.title")}
      variant="list"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <TeamCombobox
            className="w-full sm:w-60"
            clearable={false}
            label={t("console.development.performance.team")}
            teams={teamOptions}
            value={teamId}
            onChange={(v) => v && set({ team: v })}
          />
        </div>
        <PageTabs
          ariaLabel={t("console.development.performance.views")}
          value={tab}
          onChange={(k) => set({ tab: k === "board" ? null : String(k) })}
          tabs={[
            { id: "board", label: t("console.development.performance.tabBoard") },
            { id: "sessions", label: t("console.development.performance.tabSessions") },
            {
              id: "approvals",
              label: (
                <>
                  {t("console.development.performance.tabApprovals")}
                  {pending.data?.length ? (
                    <Chip className="ms-1.5" color="accent" size="sm" variant="soft">
                      <Chip.Label className="tabular-nums">{pending.data.length}</Chip.Label>
                    </Chip>
                  ) : null}
                </>
              ),
            },
            { id: "norms", label: t("console.development.performance.tabNorms") },
          ]}
        >
          <PageTabs.Panel className="pt-4" id="board">
            {teamId ? (
              <TeamBoard teamId={teamId} />
            ) : (
              <RowsSkeleton label={t("console.development.performance.loadingTeams")} rows={4} />
            )}
          </PageTabs.Panel>
          <PageTabs.Panel className="pt-4" id="sessions">
            <Sessions teamId={teamId} />
          </PageTabs.Panel>
          <PageTabs.Panel className="pt-4" id="approvals">
            <Approvals />
          </PageTabs.Panel>
          <PageTabs.Panel className="pt-4" id="norms">
            <Norms />
          </PageTabs.Panel>
        </PageTabs>
      </div>
    </PageShell>
  );
}

// --- team board --------------------------------------------------------------------------------

function TeamBoard({ teamId }: { teamId: Id<"team"> }) {
  const t = useT();
  const q = useTeamTestBoard(teamId);
  return (
    <PageState
      error={q.error}
      isPending={q.isPending}
      label={t("console.development.performance.loadingResults")}
      onRetry={() => void q.refetch()}
      rows={8}
    >
      {q.data ? <BoardTable board={q.data} /> : null}
    </PageState>
  );
}

function BoardTable({ board }: { board: TeamTestBoard }) {
  const tr = useT();
  const tested = board.rows.filter((r) =>
    Object.values(r.cells).some((c) => c.latest !== null),
  ).length;
  const improving = board.rows.reduce(
    (n, r) => n + Object.values(r.cells).filter((c) => c.trend === "improving").length,
    0,
  );
  const excellent = board.rows.reduce(
    (n, r) =>
      n + Object.values(r.cells).filter((c) => c.band === "excellent" || c.band === "above").length,
    0,
  );
  return (
    <div className="space-y-4">
      <KpiStrip label={tr("console.development.performance.figures", { team: board.team.name })}>
        <MetricKpi
          display={`${tested} / ${board.rows.length}`}
          label={tr("console.development.performance.kpiTested")}
          value={tested}
        />
        <MetricKpi
          label={tr("console.development.performance.kpiTests")}
          value={board.tests.length}
          detail={board.tests.map((t) => t.short).join(" · ")}
        />
        <MetricKpi label={tr("console.development.performance.kpiImproving")} value={improving} />
        <MetricKpi label={tr("console.development.performance.kpiAbove")} value={excellent} />
      </KpiStrip>
      {board.rows.length === 0 ? (
        <Card>
          <EmptyState
            title={tr("console.development.performance.noAthletes")}
            why={tr("console.development.performance.noAthletesWhy")}
          />
        </Card>
      ) : (
        <SummaryTable
          caption={tr("console.development.performance.latestResults", { team: board.team.name })}
          getRowId={(r) => r.athleteId}
          rows={board.rows}
          columns={[
            {
              id: "athlete",
              header: tr("console.development.performance.colAthlete"),
              cell: (r) => (
                <>
                  <Link className="font-semibold hover:underline" to={`athletes/${r.athleteId}`}>
                    {r.name}
                  </Link>
                  <span className="type-small block text-muted">
                    {r.age} ·{" "}
                    {r.gender === "female"
                      ? tr("console.development.performance.genderF")
                      : tr("console.development.performance.genderM")}
                  </span>
                </>
              ),
            },
            ...board.tests.map((t) => ({
              id: t.key,
              header: t.label,
              cell: (r: (typeof board.rows)[number]) => {
                const c = r.cells[t.key];
                return c && c.latest !== null ? (
                  <span className="flex flex-col items-start gap-1">
                    <span className="flex items-center gap-1.5 font-medium tabular-nums">
                      {c.formatted}
                      <TrendMark direction={c.trend} />
                    </span>
                    <BandChip band={c.band} percentile={c.percentile} />
                  </span>
                ) : (
                  <span className="type-small text-muted">
                    {tr("console.development.performance.notTested")}
                  </span>
                );
              },
            })),
          ]}
        />
      )}
    </div>
  );
}

// --- sessions -----------------------------------------------------------------------------------

function Sessions({ teamId }: { teamId: Id<"team"> | null }) {
  const t = useT();
  const q = useTestSessions(teamId ?? undefined);
  const navigate = useNavigate();
  const sessions = useResource({
    noun: "session",
    plural: "sessions",
    module: "M11",
    list: q,
  });

  const columns: readonly ResourceColumn<NonNullable<typeof q.data>[number]>[] = [
    {
      id: "title",
      header: t("console.development.performance.colSession"),
      isPrimary: true,
      minWidth: 180,
      value: (s) => s.title,
      cell: (s) => (
        <span>
          <span className="block font-semibold">{s.title}</span>
          <span className="type-small block text-muted">{s.team.name}</span>
        </span>
      ),
    },
    {
      id: "date",
      header: t("console.development.performance.colDate"),
      sortable: true,
      card: "field",
      value: (s) => formatDate(s.testedOn),
    },
    {
      id: "tests",
      header: t("console.development.performance.colTests"),
      card: "field",
      value: (s) =>
        s.testKeys
          .map((k) => PERFORMANCE_TESTS[k as keyof typeof PERFORMANCE_TESTS]?.short ?? k)
          .join(" · "),
    },
    {
      id: "athletes",
      header: t("console.development.performance.colAthletes"),
      align: "end",
      card: "field",
      value: (s) => s.athletes,
    },
    {
      id: "pbs",
      header: t("console.development.performance.colPbs"),
      align: "end",
      card: "field",
      value: (s) => s.personalBests,
    },
    {
      id: "recordedBy",
      header: t("console.development.performance.colRecordedBy"),
      card: "field",
      value: (s) => s.recordedByName,
    },
  ];

  return (
    <PageState
      error={q.error}
      isPending={q.isPending}
      label={t("console.development.performance.loadingSessions")}
      rows={5}
      onRetry={() => void q.refetch()}
    >
      <ResourceTable
        ariaLabel={t("console.development.performance.testingSessions")}
        columns={columns}
        csvFilename="performance-sessions"
        getRowId={(s) => s.id}
        empty={{
          title: t("console.development.performance.noSessions"),
          description: t("console.development.performance.noSessionsBody"),
        }}
        resource={sessions}
        search={false}
        onView={(s) => void navigate(`sessions/${s.id}`)}
      />
    </PageState>
  );
}

export function TestSessionRoute() {
  const t = useT();
  const { sessionId } = useParams();
  const q = useTestSession(sessionId as Id<"testSession">);
  return (
    <RouteDrawer
      kind="testing-session"
      ariaLabel={t("console.development.performance.testingSession")}
      size="xl"
    >
      {q.isError ? (
        <ResourceDrawer
          cancelLabel={t("console.development.performance.close")}
          title={t("console.development.performance.testingSession")}
        >
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer
          cancelLabel={t("console.development.performance.close")}
          title={t("console.development.performance.testingSession")}
        >
          <RowsSkeleton label={t("console.development.performance.loadingResults")} rows={8} />
        </ResourceDrawer>
      ) : (
        <SessionDetail s={q.data} />
      )}
    </RouteDrawer>
  );
}

function SessionDetail({ s }: { s: TestSessionDetail }) {
  const tr = useT();
  const tests = s.tests.filter((t) => s.testKeys.includes(t.key));
  const byAthlete = new Map(s.roster.map((r) => [r.athleteId as string, r]));
  const ids = [...new Set(s.results.map((r) => r.athleteId))];
  return (
    <ResourceDrawer
      cancelLabel={tr("console.development.performance.close")}
      meta={
        <Chip size="sm" variant="soft">
          <Chip.Label>{s.team.name}</Chip.Label>
        </Chip>
      }
      subtitle={tr("console.development.performance.recordedOnBy", {
        date: formatDate(s.testedOn),
        name: s.recordedByName,
      })}
      title={s.title}
    >
      <div className="space-y-6">
        <DrawerFacts
          items={[
            { label: tr("console.development.performance.colAthletes"), value: s.athletes },
            { label: tr("console.development.performance.results"), value: s.resultCount },
            { label: tr("console.development.performance.personalBests"), value: s.personalBests },
            {
              label: tr("console.development.performance.colTests"),
              value: tests.map((t) => t.short).join(" · "),
            },
          ]}
        />
        <SummaryTable
          caption={tr("console.development.performance.results")}
          getRowId={(id) => id}
          rows={ids}
          columns={[
            {
              id: "athlete",
              header: tr("console.development.performance.colAthlete"),
              cell: (id) =>
                byAthlete.get(id)?.name ?? s.results.find((r) => r.athleteId === id)?.athleteName,
            },
            ...tests.map((t) => ({
              id: t.key,
              header: t.short,
              cell: (id: string) => {
                const r = s.results.find((x) => x.athleteId === id && x.testKey === t.key);
                return r ? (
                  <span className="flex flex-col items-start gap-1">
                    <span className="font-medium tabular-nums">
                      {r.formatted}
                      {r.pb ? (
                        <Chip className="ms-1.5" color="success" size="sm" variant="soft">
                          <Chip.Label>{tr("console.development.performance.pb")}</Chip.Label>
                        </Chip>
                      ) : null}
                    </span>
                    <BandChip band={r.band} percentile={r.percentile} />
                  </span>
                ) : (
                  <span className="type-small text-muted">—</span>
                );
              },
            })),
          ]}
        />
      </div>
    </ResourceDrawer>
  );
}

// --- one athlete --------------------------------------------------------------------------------

export function AthletePerformanceRoute() {
  const tr = useT();
  const { athleteId } = useParams();
  const q = useAthletePerformance(athleteId as Id<"athlete">);
  return (
    <RouteDrawer
      kind="athlete-performance"
      ariaLabel={tr("console.development.performance.athletePerformance")}
      size="lg"
    >
      {q.isError ? (
        <ResourceDrawer
          cancelLabel={tr("console.development.performance.close")}
          title={tr("console.development.performance.performance")}
        >
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer
          cancelLabel={tr("console.development.performance.close")}
          title={tr("console.development.performance.performance")}
        >
          <RowsSkeleton label={tr("console.development.performance.loadingResults")} rows={6} />
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel={tr("console.development.performance.close")}
          subtitle={`${q.data.age} · ${q.data.gender === "female" ? tr("console.development.performance.female") : tr("console.development.performance.male")} · ${q.data.sports.map((k) => sport(k).name).join(", ")}`}
          title={q.data.athleteName}
        >
          <div className="space-y-6">
            {q.data.tests.map((t) => (
              <DrawerSection key={t.test.key} title={t.test.label}>
                <div className="flex flex-wrap items-center gap-4">
                  <Sparkline
                    label={tr("console.development.performance.overTime", { test: t.test.label })}
                    lowerIsBetter={t.test.lowerIsBetter}
                    points={t.history.map((h) => ({ value: h.value, pb: h.pb }))}
                  />
                  {/* Latest / best / age median on the KPI primitive (E23); the server formats each. */}
                  <KpiStrip className="min-w-0 flex-1" label={t.test.label}>
                    <MetricKpi
                      display={t.latest?.formatted ?? "—"}
                      label={tr("console.development.performance.latest")}
                      value={t.latest?.value ?? null}
                    />
                    <MetricKpi
                      display={t.bestFormatted}
                      label={tr("console.development.performance.best")}
                      value={t.best}
                    />
                    <MetricKpi
                      display={t.median ?? "—"}
                      label={tr("console.development.performance.ageMedian")}
                      value={null}
                    />
                  </KpiStrip>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <BandChip band={t.latest?.band ?? null} percentile={t.latest?.percentile} />
                  <TrendMark direction={t.trend.direction} showLabel />
                  {t.trend.changePct !== null ? (
                    <span className="type-small text-muted tabular-nums">
                      {tr("console.development.performance.changeOver", {
                        change: `${t.trend.changePct > 0 ? "+" : ""}${t.trend.changePct}`,
                        count: t.trend.points,
                      })}
                    </span>
                  ) : null}
                </div>
              </DrawerSection>
            ))}
            {q.data.tests.length === 0 ? (
              <EmptyState
                title={tr("console.development.performance.noTests")}
                why={tr("console.development.performance.noTestsWhy")}
              />
            ) : null}
            <GradingHistory athleteId={athleteId as Id<"athlete">} />
          </div>
        </ResourceDrawer>
      )}
    </RouteDrawer>
  );
}

// --- PB approvals -------------------------------------------------------------------------------

function Approvals() {
  const t = useT();
  const q = usePbSuggestions();
  const [show, setShow] = useState<"pending" | "all">("pending");
  const rows = (q.data ?? []).filter((s) => show === "all" || s.status === "pending");
  return (
    <PageState
      error={q.error}
      isPending={q.isPending}
      label={t("console.development.performance.loadingSuggestions")}
      rows={5}
      onRetry={() => void q.refetch()}
    >
      <div className="space-y-3">
        <p className="type-small max-w-prose text-muted">
          {t("console.development.performance.approvalsIntro")}
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={show === "pending" ? "secondary" : "ghost"}
            onPress={() => setShow("pending")}
          >
            {t("console.development.performance.pending")}
          </Button>
          <Button
            size="sm"
            variant={show === "all" ? "secondary" : "ghost"}
            onPress={() => setShow("all")}
          >
            {t("console.development.performance.all")}
          </Button>
        </div>
        {rows.length === 0 ? (
          <Card>
            <EmptyState
              title={t("console.development.performance.nothingTitle")}
              why={t("console.development.performance.nothingBody")}
            />
          </Card>
        ) : (
          <ul className="space-y-2">
            {rows.map((s) => (
              <SuggestionRow key={s.id} s={s} />
            ))}
          </ul>
        )}
      </div>
    </PageState>
  );
}

function SuggestionRow({ s }: { s: PbSuggestionView }) {
  const t = useT();
  const decide = useDecidePbSuggestion();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const fmt = (v: number | null) =>
    v === null
      ? "—"
      : s.testKey.startsWith("swim_")
        ? formatTestValue(PERFORMANCE_TESTS.swim_50_free, v)
        : String(v);
  const run = async (decision: "approve" | "reject") => {
    try {
      await decide.mutateAsync({
        suggestionId: s.id,
        decision,
        note: decision === "reject" ? note : undefined,
      });
      notify.success(
        decision === "approve"
          ? t("console.development.performance.cardUpdated", { name: s.athleteName })
          : t("console.development.performance.suggestionRejected"),
      );
      setRejecting(false);
    } catch (e) {
      notify.danger(
        e instanceof Error ? e.message : t("console.development.performance.saveFailed"),
      );
    }
  };
  return (
    <li>
      <Card className="p-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">
              {s.athleteName}
              <span className="type-small ms-2 font-normal text-muted">{s.team.name}</span>
            </p>
            <p className="type-small">
              {s.attributeLabel}:{" "}
              <FromTo
                from={<span className="tabular-nums">{fmt(s.from)}</span>}
                to={<span className="font-semibold tabular-nums">{fmt(s.to)}</span>}
              />
            </p>
            <p className="type-small text-muted">
              {s.source === "gala" ? t("console.development.performance.galaPrefix") : ""}
              {s.testLabel} — {s.basis}
            </p>
            {s.status !== "pending" ? (
              <p className="type-small text-muted">
                {s.decidedByName
                  ? s.status === "approved"
                    ? t("console.development.performance.approvedBy", { name: s.decidedByName })
                    : t("console.development.performance.rejectedBy", { name: s.decidedByName })
                  : s.status === "approved"
                    ? t("console.development.performance.approved")
                    : t("console.development.performance.rejected")}
                {s.note ? ` — “${s.note}”` : ""}
              </p>
            ) : null}
          </div>
          {s.status === "pending" ? (
            s.canDecide ? (
              <div className="flex gap-2">
                <Button isPending={decide.isPending} size="sm" onPress={() => void run("approve")}>
                  <CircleCheck aria-hidden className="size-4" />
                  {t("console.development.performance.approve")}
                </Button>
                <Button size="sm" variant="secondary" onPress={() => setRejecting((v) => !v)}>
                  <CircleXmark aria-hidden className="size-4" />
                  {t("console.development.performance.reject")}
                </Button>
              </div>
            ) : (
              <span className="type-small text-muted">
                {t("console.development.performance.waitingCoach")}
              </span>
            )
          ) : null}
        </div>
        {rejecting ? (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <TextField className="min-w-60 flex-1" value={note} onChange={setNote}>
              <Input
                aria-label={t("console.development.performance.whyReject")}
                placeholder={t("console.development.performance.whyRejectPlaceholder")}
              />
            </TextField>
            <Button
              isDisabled={!note.trim()}
              isPending={decide.isPending}
              size="sm"
              variant="danger-soft"
              onPress={() => void run("reject")}
            >
              {t("console.development.performance.rejectSuggestion")}
            </Button>
          </div>
        ) : null}
      </Card>
    </li>
  );
}

// --- norms --------------------------------------------------------------------------------------

function Norms() {
  const tr = useT();
  const [testKey, setTestKey] = useState<PerformanceTestKey>("sprint_20m");
  const q = useNormTable(testKey);
  const save = useSaveNormTable();
  const [gender, setGender] = useState<"male" | "female">("male");
  // null = viewing; otherwise the editor's cells (both genders, so switching keeps edits).
  const [draft, setDraft] = useState<NormDraft | null>(null);
  const [bad, setBad] = useState<readonly string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const submit = async (rows: NormRow[], message: string) => {
    try {
      await save.mutateAsync({ testKey, rows });
      notify.success(message);
      setDraft(null);
      setBad([]);
      setError(null);
    } catch (e) {
      notify.danger(
        e instanceof Error ? e.message : tr("console.development.performance.saveFailed"),
      );
    }
  };

  const onSave = async () => {
    if (!draft || !q.data) return;
    const out = rowsFromDraft(testKey, q.data.test, draft);
    setBad(out.bad);
    setError(out.bad.length ? tr("console.development.performance.normsFixCells") : out.error);
    if (out.bad.length || out.error) return;
    await submit(out.rows, tr("console.development.performance.normsSaved"));
  };

  const anchorColumn = (a: NormAnchor) => ({
    id: a,
    header: a.toUpperCase(),
    cell: (r: NormRow) => {
      if (!q.data) return null;
      if (!draft) return <span className="tabular-nums">{formatTestValue(q.data.test, r[a])}</span>;
      const k = draftKey(r.gender, r.age, a);
      return (
        <TextField
          aria-label={tr("console.development.performance.normCellAria", {
            anchor: a.toUpperCase(),
            age: r.age,
          })}
          isInvalid={bad.includes(k)}
          value={draft[k] ?? ""}
          onChange={(v) => setDraft({ ...draft, [k]: v })}
        >
          <Input className="w-24 tabular-nums" inputMode="decimal" />
        </TextField>
      );
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <PickSelect
          label={tr("console.development.performance.test")}
          options={Object.values(PERFORMANCE_TESTS).map((t) => ({ id: t.key, label: t.label }))}
          value={testKey}
          onChange={(v) => {
            setTestKey(v as PerformanceTestKey);
            setDraft(null);
            setBad([]);
            setError(null);
          }}
        />
        <PickSelect
          className="w-full sm:w-40"
          label={tr("console.development.performance.gender")}
          options={[
            { id: "male", label: tr("console.development.performance.boysMen") },
            { id: "female", label: tr("console.development.performance.girlsWomen") },
          ]}
          value={gender}
          onChange={(v) => setGender(v as "male" | "female")}
        />
        {q.data?.canEdit ? (
          <div className="ms-auto flex flex-wrap gap-2">
            {draft ? (
              <>
                <Button variant="tertiary" onPress={() => setDraft(null)}>
                  {tr("console.drawer.cancel")}
                </Button>
                <Button isPending={save.isPending} onPress={() => void onSave()}>
                  {tr("console.development.performance.saveNorms")}
                </Button>
              </>
            ) : (
              <>
                {q.data.custom ? (
                  <Button variant="danger-soft" onPress={() => setConfirmReset(true)}>
                    {tr("console.development.performance.resetNorms")}
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  onPress={() => setDraft(draftFromRows(q.data.test, q.data.rows))}
                >
                  {tr("console.development.performance.editNorms")}
                </Button>
              </>
            )}
          </div>
        ) : null}
      </div>
      <PageState
        error={q.error}
        isPending={q.isPending}
        label={tr("console.development.performance.loadingNorms")}
        onRetry={() => void q.refetch()}
        rows={8}
      >
        {q.data ? (
          <>
            <p className="type-small text-muted">
              {q.data.source}.{" "}
              {q.data.test.lowerIsBetter
                ? tr("console.development.performance.percentilesLower")
                : tr("console.development.performance.percentiles")}
              {draft ? (
                <>
                  {" "}
                  {q.data.test.format === "swim_time"
                    ? tr("console.development.performance.normsEditHintSwim")
                    : tr("console.development.performance.normsEditHint", {
                        unit: q.data.test.unit,
                      })}
                </>
              ) : null}
            </p>
            {error ? (
              <p className="type-small text-danger" role="alert">
                {error}
              </p>
            ) : null}
            <SummaryTable
              caption={tr("console.development.performance.normsAria", { test: q.data.test.label })}
              getRowId={(r) => String(r.age)}
              rows={q.data.rows.filter((r) => r.gender === gender)}
              columns={[
                {
                  id: "age",
                  header: tr("console.development.performance.age"),
                  cell: (r) => <span className="tabular-nums">{r.age}</span>,
                },
                ...NORM_ANCHORS.map(anchorColumn),
              ]}
            />
          </>
        ) : null}
      </PageState>
      <ConfirmDialog
        isOpen={confirmReset}
        spec={{
          title: tr("console.development.performance.resetNormsTitle"),
          body: tr("console.development.performance.resetNormsBody"),
          confirmLabel: tr("console.development.performance.resetNorms"),
        }}
        onConfirm={() => submit([], tr("console.development.performance.normsReset"))}
        onOpenChange={setConfirmReset}
      />
    </div>
  );
}

// --- record results (focus flow) ---------------------------------------------------------------

type RecordValues = {
  teamId: string | null;
  testedOn: string | null;
  title: string;
  /** `${athleteId}:${testKey}` → what the coach typed. */
  grid: Record<string, string>;
  /** athleteId → name, filled by the grid step (for messages). */
  names: Record<string, string>;
};

interface RecordData {
  teams: readonly TeamPickerTeam[];
  today: string;
}

const cellKey = (athleteId: string, testKey: string) => `${athleteId}:${testKey}`;

function parseGrid(values: RecordValues, tr: ReturnType<typeof useT>) {
  const rows: { athleteId: Id<"athlete">; testKey: string; value: number }[] = [];
  const errors: Record<string, string> = {};
  for (const [k, rawValue] of Object.entries(values.grid)) {
    const raw = rawValue.trim();
    if (!raw) continue;
    const [athleteId, testKey] = k.split(":") as [string, string];
    const t = PERFORMANCE_TESTS[testKey as keyof typeof PERFORMANCE_TESTS];
    if (!t) continue;
    const v = parseTestValue(t, raw);
    const why =
      v === null
        ? tr("console.development.performance.couldntRead", { raw })
        : validateTestValue(t, v);
    if (why)
      errors[k] =
        `${values.names[athleteId] ?? tr("console.development.performance.colAthlete")} · ${t.short}: ${why}`;
    else rows.push({ athleteId: athleteId as Id<"athlete">, testKey, value: v! });
  }
  return { rows, errors };
}

function useRecordFlow() {
  const tr = useT();
  return useMemo(
    () =>
      defineCreateFlow<RecordValues, RecordData>({
        id: "development.record-tests",
        resource: "performance-tests",
        tier: "focus",
        module: "M11",
        title: tr("console.development.performance.recordTitle"),
        description: tr("console.development.performance.recordDescription"),
        submitLabel: tr("console.development.performance.saveResults"),
        review: false,
        draft: true,
        initialValues: (d) => ({
          teamId: d.teams[0]?.id ?? null,
          testedOn: d.today,
          title: "",
          grid: {},
          names: {},
        }),
        steps: [
          {
            id: "session",
            title: tr("console.development.performance.colSession"),
            fields: (d) => [
              {
                kind: "select",
                name: "teamId",
                label: tr("console.development.performance.team"),
                required: true,
                options: d.teams.map((t) => ({ id: t.id, label: t.name })),
                teams: d.teams,
              },
              {
                kind: "date",
                name: "testedOn",
                label: tr("console.development.performance.testDay"),
                required: true,
                validate: (v) =>
                  typeof v === "string" && v > d.today
                    ? tr("console.development.performance.pickTodayOrEarlier")
                    : null,
              },
              {
                kind: "text",
                name: "title",
                label: tr("console.development.performance.sessionName"),
                placeholder: tr("console.development.performance.sessionNamePlaceholder"),
              },
            ],
          },
          {
            id: "grid",
            title: tr("console.development.performance.results"),
            render: ({ values, set, errors, showErrors }) => (
              <ResultsGrid
                errors={showErrors ? errors : {}}
                values={values}
                onChange={(grid) => set("grid", grid)}
                onNames={(names) => set("names", names)}
              />
            ),
            validate: (values) => {
              const { rows, errors } = parseGrid(values, tr);
              if (rows.length === 0 && Object.keys(errors).length === 0)
                return { grid: tr("console.development.performance.enterOne") };
              return errors;
            },
            summarize: (values) => [
              {
                label: tr("console.development.performance.results"),
                value: parseGrid(values, tr).rows.length,
              },
            ],
          },
        ],
      }),
    [tr],
  );
}

/** The data attributes that mark a result box and hold its row and its test column on the grid. */
const ENTRY_ROW = "data-entry-row";
const ENTRY_COLUMN = "data-entry-column";

/** Focuses the box on row `index` of the test column `column` inside `root` and selects its text. */
function focusEntry(root: HTMLElement | null, index: number, column: string) {
  const box = root?.querySelector(
    `input[${ENTRY_ROW}="${index}"][${ENTRY_COLUMN}="${CSS.escape(column)}"]`,
  );
  if (box instanceof HTMLInputElement) {
    box.focus();
    box.select();
  }
}

type BoardRow = TeamTestBoard["rows"][number];
type BoardTest = TeamTestBoard["tests"][number];

/**
 * The results grid of the record-results flow: the data-entry table of ui.md 5g.7 (a HeroUI Table,
 * one labelled box per athlete and test, Enter and arrow-down move down a test's column, a totals
 * row). Only the table and its row components sit between the check-platform data-entry markers.
 */
function ResultsGrid({
  values,
  errors,
  onChange,
  onNames,
}: {
  values: RecordValues;
  errors: Readonly<Record<string, string>>;
  onChange: (grid: Record<string, string>) => void;
  onNames: (names: Record<string, string>) => void;
}) {
  const tr = useT();
  const board = useTeamTestBoard(values.teamId as Id<"team"> | null);
  const roster = board.data?.rows ?? [];
  const tests = board.data?.tests ?? [];
  const namesKey = roster.map((r) => r.athleteId).join(",");
  useEffect(() => {
    if (roster.length) onNames(Object.fromEntries(roster.map((r) => [r.athleteId, r.name])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [namesKey]);
  const list = Object.values(errors);
  const sheetRef = useRef<HTMLDivElement>(null);
  /** How many athletes have a value typed in each test's column (the totals row). */
  const entered = Object.fromEntries(
    tests.map((t) => [
      t.key,
      roster.filter((a) => (values.grid[cellKey(a.athleteId, t.key)] ?? "").trim() !== "").length,
    ]),
  );

  /**
   * The result boxes' keys, before the grid sees them (capture phase): Enter and the up and down
   * arrows move along the same test's column, typing and the caret keys stay in the box, the rest
   * goes on (ui.md 5g.7).
   */
  const onEntryKeys = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const box = e.target;
    if (!(box instanceof HTMLInputElement)) return;
    const row = box.getAttribute(ENTRY_ROW);
    const column = box.getAttribute(ENTRY_COLUMN);
    if (row === null || column === null) return;
    const action = entryKey(e, Number(row), roster.length);
    if (action.kind === "pass") return;
    e.stopPropagation();
    if (action.kind === "box") return;
    e.preventDefault();
    if (action.kind === "move") focusEntry(sheetRef.current, action.to, column);
  };

  return (
    <PageState
      error={board.error}
      isPending={board.isPending}
      label={tr("console.development.performance.loadingSquad")}
      rows={6}
      onRetry={() => void board.refetch()}
    >
      {!board.data ? null : roster.length === 0 ? (
        <EmptyState
          title={tr("console.development.performance.teamNoAthletes")}
          why={tr("console.development.performance.noAthletesWhy")}
        />
      ) : (
        <div className="space-y-3">
          <p className="type-small text-muted">
            {tr("console.development.performance.gridIntro", {
              team: board.data.team.name,
              sport: sport(board.data.team.sportKey).name.toLowerCase(),
              ageGroup: board.data.team.ageGroup,
            })}{" "}
            {tr("console.development.performance.swimTimesAs")}{" "}
            <span className="font-mono">m:ss.hh</span>{" "}
            {tr("console.development.performance.swimTimesRest")}
          </p>
          {/* The data-entry table (ui.md 5g.7): the wrapper keeps the boxes' keys from the grid. */}
          <div ref={sheetRef} onKeyDownCapture={onEntryKeys}>
            {/* check-platform: data-entry-table begin */}
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content
                  aria-label={tr("console.development.performance.results")}
                  style={{ minWidth: 560 }}
                >
                  <Table.Header>
                    <Table.Column id="athlete" isRowHeader>
                      {tr("console.development.performance.colAthlete")}
                    </Table.Column>
                    {tests.map((t) => (
                      <Table.Column key={t.key} id={t.key}>
                        {t.short}{" "}
                        <span className="font-normal text-muted">
                          {t.format === "swim_time" ? "m:ss.hh" : t.unit}
                        </span>
                      </Table.Column>
                    ))}
                  </Table.Header>
                  <Table.Body
                    renderEmptyState={() => (
                      <p className="px-4 py-6 type-body text-muted">
                        {tr("console.development.performance.teamNoAthletes")}
                      </p>
                    )}
                  >
                    {roster.map((a, index) => (
                      <ResultRow
                        key={a.athleteId}
                        errors={errors}
                        grid={values.grid}
                        index={index}
                        row={a}
                        tests={tests}
                        onChange={onChange}
                      />
                    ))}
                    <TotalsRow entered={entered} rows={roster.length} tests={tests} />
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
            {/* check-platform: data-entry-table end */}
          </div>
          {list.length ? (
            <ul className="type-small space-y-0.5 text-danger" role="alert">
              {list.slice(0, 6).map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </PageState>
  );
}

/* check-platform: data-entry-table begin */
/** One athlete's row: the name (the row header) and one labelled result box per test. */
function ResultRow({
  row: a,
  index,
  tests,
  grid,
  errors,
  onChange,
}: {
  row: BoardRow;
  /** The row's place on the grid: Enter and the arrows move by it. */
  index: number;
  tests: readonly BoardTest[];
  grid: Record<string, string>;
  errors: Readonly<Record<string, string>>;
  onChange: (grid: Record<string, string>) => void;
}) {
  return (
    <Table.Row id={a.athleteId}>
      <Table.Cell className="font-medium">{a.name}</Table.Cell>
      {tests.map((t) => {
        const k = cellKey(a.athleteId, t.key);
        const last = a.cells[t.key];
        return (
          <Table.Cell key={t.key}>
            <TextField
              aria-label={`${a.name} ${t.label}`}
              isInvalid={!!errors[k]}
              value={grid[k] ?? ""}
              onChange={(v) => onChange({ ...grid, [k]: v })}
            >
              <Input
                autoComplete="off"
                className="w-24 text-end tabular-nums"
                data-entry-column={t.key}
                data-entry-row={index}
                enterKeyHint="next"
                inputMode="decimal"
                placeholder={last?.latest != null ? last.formatted : ""}
              />
            </TextField>
          </Table.Cell>
        );
      })}
    </Table.Row>
  );
}

/**
 * The grid's last row: how many athletes have a result typed in each test's column, out of the
 * athletes listed; nothing typed yet reads "—", never 0.
 */
function TotalsRow({
  tests,
  entered,
  rows,
}: {
  tests: readonly BoardTest[];
  entered: Readonly<Record<string, number>>;
  rows: number;
}) {
  const tr = useT();
  return (
    <Table.Row className="font-semibold" id="totals">
      <Table.Cell>{tr("console.development.footbar.charts.total")}</Table.Cell>
      {tests.map((t) => (
        <Table.Cell key={t.key} className="type-data whitespace-nowrap">
          {entered[t.key]
            ? tr("console.inventory.stocktake.progress", {
                counted: formatNumber(entered[t.key]!),
                total: formatNumber(rows),
              })
            : "—"}
        </Table.Cell>
      ))}
    </Table.Row>
  );
}
/* check-platform: data-entry-table end */

export function RecordResultsRoute() {
  const openedAt = useNow();
  const tr = useT();
  const recordFlow = useRecordFlow();
  const teams = useAdminTeams();
  const record = useRecordTestResults();
  const [params] = useSearchParams();
  const preset = params.get("team");
  const data = useMemo((): RecordData | undefined => {
    if (!teams.data) return undefined;
    const list = teams.data.map((r) => ({
      id: r.team.id,
      name: r.team.name,
      sportKey: r.team.sportKey,
      ageGroup: r.team.ageGroup,
    }));
    return {
      teams: preset
        ? [...list.filter((t) => t.id === preset), ...list.filter((t) => t.id !== preset)]
        : list,
      today: academyToday(new Date(openedAt)),
    };
  }, [openedAt, teams.data, preset]);

  return (
    <CreateFlow
      data={data}
      flow={recordFlow}
      onSubmit={async (v: RecordValues) => {
        const { rows } = parseGrid(v, tr);
        const out = await record.mutateAsync({
          teamId: v.teamId as Id<"team">,
          testedOn: v.testedOn!,
          title: v.title.trim() || undefined,
          results: rows,
        });
        notify.success(tr("console.development.performance.resultsSaved", { count: rows.length }), {
          description: out.personalBests.length
            ? `${tr("console.development.performance.pbCount", { count: out.personalBests.length })}${
                out.suggestions
                  ? tr("console.development.performance.suggestionsToReview", {
                      count: out.suggestions,
                    })
                  : ""
              }`
            : undefined,
        });
        return {
          to: `/development/performance/sessions/${out.session.id}?team=${v.teamId}&tab=sessions`,
        };
      }}
    />
  );
}
