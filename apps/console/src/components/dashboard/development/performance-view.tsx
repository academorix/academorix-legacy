import type { PbSuggestionView, TeamTestBoard, TestSessionDetail } from "@academorix/api";
import {
  useAdminTeams,
  useAthletePerformance,
  useDecidePbSuggestion,
  useNormTable,
  usePbSuggestions,
  useRecordTestResults,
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
} from "@academorix/domain";
import { CircleCheck, CircleXmark, Plus } from "@gravity-ui/icons";
import { Button, Card, Chip, Input, Table, TextField, toast } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { KpiStrip, MetricKpi } from "../analytics";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { PageShell } from "../layout";
import { EmptyNote, ErrorNote, RowsSkeleton } from "../ui";
import { BandChip, PickSelect, Sparkline, TrendMark } from "./kit";
import { PageTabs } from "../layout";
import { FromTo } from "../from-to";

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
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const teams = useAdminTeams();
  const teamOptions = useMemo(
    () =>
      (teams.data ?? []).map((r) => ({
        id: r.team.id,
        label: `${r.team.name} · ${sport(r.team.sportKey).name}`,
      })),
    [teams.data],
  );
  const teamId = (params.get("team") ?? teamOptions[0]?.id ?? null) as Id<"team"> | null;
  const tab = (params.get("tab") as Tab | null) ?? "board";
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };
  const pending = usePbSuggestions({ status: "pending" });

  return (
    <PageShell
      actions={
        <Button onPress={() => void navigate(`record${teamId ? `?team=${teamId}` : ""}`)}>
          <Plus aria-hidden className="size-4" />
          Record results
        </Button>
      }
      description="Test batteries per sport and age, bulk results, norms by age and gender, trends — and personal bests the coach approves into the player card."
      title="Performance tests"
      variant="list"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <PickSelect
            label="Team"
            options={teamOptions}
            value={teamId}
            onChange={(v) => set({ team: v })}
          />
        </div>
        <PageTabs
          ariaLabel="Performance views"
          value={tab}
          onChange={(k) => set({ tab: k === "board" ? null : String(k) })}
          tabs={[
            { id: "board", label: "Team board" },
            { id: "sessions", label: "Sessions" },
            {
              id: "approvals",
              label: (
                <>
                  PB approvals
                  {pending.data?.length ? (
                    <Chip className="ms-1.5" color="accent" size="sm" variant="soft">
                      <Chip.Label className="tabular-nums">{pending.data.length}</Chip.Label>
                    </Chip>
                  ) : null}
                </>
              ),
            },
            { id: "norms", label: "Norms" },
          ]}
        >
          <PageTabs.Panel className="pt-4" id="board">
            {teamId ? (
              <TeamBoard teamId={teamId} />
            ) : (
              <RowsSkeleton label="Loading teams" rows={4} />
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
  const q = useTeamTestBoard(teamId);
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <RowsSkeleton label="Loading results" rows={8} />;
  return <BoardTable board={q.data} />;
}

function BoardTable({ board }: { board: TeamTestBoard }) {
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
      <KpiStrip label={`${board.team.name} figures`}>
        <MetricKpi
          display={`${tested} / ${board.rows.length}`}
          label="Athletes tested"
          value={tested}
        />
        <MetricKpi
          label="Tests in battery"
          value={board.tests.length}
          detail={board.tests.map((t) => t.short).join(" · ")}
        />
        <MetricKpi label="Improving results" value={improving} />
        <MetricKpi label="Above-average results" value={excellent} />
      </KpiStrip>
      {board.rows.length === 0 ? (
        <Card>
          <EmptyNote title="No athletes on this team" />
        </Card>
      ) : (
        <Table>
          <Table.ScrollContainer>
            <Table.Content
              aria-label={`${board.team.name} latest results`}
              className="min-w-[760px]"
            >
              <Table.Header>
                <Table.Column isRowHeader>Athlete</Table.Column>
                {board.tests.map((t) => (
                  <Table.Column key={t.key}>{t.label}</Table.Column>
                ))}
              </Table.Header>
              <Table.Body>
                {board.rows.map((r) => (
                  <Table.Row key={r.athleteId} id={r.athleteId}>
                    <Table.Cell>
                      <Link
                        className="font-semibold hover:underline"
                        to={`athletes/${r.athleteId}`}
                      >
                        {r.name}
                      </Link>
                      <span className="type-small block text-muted">
                        {r.age} · {r.gender === "female" ? "F" : "M"}
                      </span>
                    </Table.Cell>
                    {board.tests.map((t) => {
                      const c = r.cells[t.key];
                      return (
                        <Table.Cell key={t.key}>
                          {c && c.latest !== null ? (
                            <span className="flex flex-col items-start gap-1">
                              <span className="flex items-center gap-1.5 font-medium tabular-nums">
                                {c.formatted}
                                <TrendMark direction={c.trend} />
                              </span>
                              <BandChip band={c.band} percentile={c.percentile} />
                            </span>
                          ) : (
                            <span className="type-small text-muted">Not tested</span>
                          )}
                        </Table.Cell>
                      );
                    })}
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      )}
    </div>
  );
}

// --- sessions -----------------------------------------------------------------------------------

function Sessions({ teamId }: { teamId: Id<"team"> | null }) {
  const q = useTestSessions(teamId ?? undefined);
  const navigate = useNavigate();
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <RowsSkeleton label="Loading sessions" rows={5} />;
  if (q.data.length === 0)
    return (
      <Card>
        <EmptyNote title="No testing sessions yet">
          Record the first battery for this team.
        </EmptyNote>
      </Card>
    );
  return (
    <Table>
      <Table.ScrollContainer>
        <Table.Content
          aria-label="Testing sessions"
          className="min-w-[640px]"
          onRowAction={(k) => void navigate(`sessions/${String(k)}`)}
        >
          <Table.Header>
            <Table.Column isRowHeader>Session</Table.Column>
            <Table.Column>Date</Table.Column>
            <Table.Column>Tests</Table.Column>
            <Table.Column>Athletes</Table.Column>
            <Table.Column>PBs</Table.Column>
            <Table.Column>Recorded by</Table.Column>
          </Table.Header>
          <Table.Body>
            {q.data.map((s) => (
              <Table.Row key={s.id} id={s.id}>
                <Table.Cell>
                  <span className="font-semibold">{s.title}</span>
                  <span className="type-small block text-muted">{s.team.name}</span>
                </Table.Cell>
                <Table.Cell>{formatDate(s.testedOn)}</Table.Cell>
                <Table.Cell>
                  {s.testKeys
                    .map((k) => PERFORMANCE_TESTS[k as keyof typeof PERFORMANCE_TESTS]?.short ?? k)
                    .join(" · ")}
                </Table.Cell>
                <Table.Cell className="tabular-nums">{s.athletes}</Table.Cell>
                <Table.Cell className="tabular-nums">{s.personalBests}</Table.Cell>
                <Table.Cell>{s.recordedByName}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}

export function TestSessionRoute() {
  const { sessionId } = useParams();
  const q = useTestSession(sessionId as Id<"testSession">);
  return (
    <RouteDrawer ariaLabel="Testing session" size="xl">
      {q.isError ? (
        <ResourceDrawer cancelLabel="Close" title="Testing session">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer cancelLabel="Close" title="Testing session">
          <RowsSkeleton label="Loading results" rows={8} />
        </ResourceDrawer>
      ) : (
        <SessionDetail s={q.data} />
      )}
    </RouteDrawer>
  );
}

function SessionDetail({ s }: { s: TestSessionDetail }) {
  const tests = s.tests.filter((t) => s.testKeys.includes(t.key));
  const byAthlete = new Map(s.roster.map((r) => [r.athleteId as string, r]));
  const ids = [...new Set(s.results.map((r) => r.athleteId))];
  return (
    <ResourceDrawer
      cancelLabel="Close"
      meta={
        <Chip size="sm" variant="soft">
          <Chip.Label>{s.team.name}</Chip.Label>
        </Chip>
      }
      subtitle={`${formatDate(s.testedOn)} · recorded by ${s.recordedByName}`}
      title={s.title}
    >
      <div className="space-y-6">
        <DrawerFacts
          items={[
            { label: "Athletes", value: s.athletes },
            { label: "Results", value: s.resultCount },
            { label: "Personal bests", value: s.personalBests },
            { label: "Tests", value: tests.map((t) => t.short).join(" · ") },
          ]}
        />
        <Table>
          <Table.ScrollContainer>
            <Table.Content aria-label="Results" className="min-w-[640px]">
              <Table.Header>
                <Table.Column isRowHeader>Athlete</Table.Column>
                {tests.map((t) => (
                  <Table.Column key={t.key}>{t.short}</Table.Column>
                ))}
              </Table.Header>
              <Table.Body>
                {ids.map((id) => (
                  <Table.Row key={id} id={id}>
                    <Table.Cell>
                      {byAthlete.get(id)?.name ??
                        s.results.find((r) => r.athleteId === id)?.athleteName}
                    </Table.Cell>
                    {tests.map((t) => {
                      const r = s.results.find((x) => x.athleteId === id && x.testKey === t.key);
                      return (
                        <Table.Cell key={t.key}>
                          {r ? (
                            <span className="flex flex-col items-start gap-1">
                              <span className="font-medium tabular-nums">
                                {r.formatted}
                                {r.pb ? (
                                  <Chip className="ms-1.5" color="success" size="sm" variant="soft">
                                    <Chip.Label>PB</Chip.Label>
                                  </Chip>
                                ) : null}
                              </span>
                              <BandChip band={r.band} percentile={r.percentile} />
                            </span>
                          ) : (
                            <span className="type-small text-muted">—</span>
                          )}
                        </Table.Cell>
                      );
                    })}
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      </div>
    </ResourceDrawer>
  );
}

// --- one athlete --------------------------------------------------------------------------------

export function AthletePerformanceRoute() {
  const { athleteId } = useParams();
  const q = useAthletePerformance(athleteId as Id<"athlete">);
  return (
    <RouteDrawer ariaLabel="Athlete performance" size="lg">
      {q.isError ? (
        <ResourceDrawer cancelLabel="Close" title="Performance">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer cancelLabel="Close" title="Performance">
          <RowsSkeleton label="Loading results" rows={6} />
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel="Close"
          subtitle={`${q.data.age} · ${q.data.gender === "female" ? "Female" : "Male"} · ${q.data.sports.map((k) => sport(k).name).join(", ")}`}
          title={q.data.athleteName}
        >
          <div className="space-y-6">
            {q.data.tests.map((t) => (
              <DrawerSection key={t.test.key} title={t.test.label}>
                <div className="flex flex-wrap items-center gap-4">
                  <Sparkline
                    label={`${t.test.label} over time`}
                    lowerIsBetter={t.test.lowerIsBetter}
                    points={t.history.map((h) => ({ value: h.value, pb: h.pb }))}
                  />
                  <dl className="grid flex-1 grid-cols-3 gap-3 text-sm">
                    <div>
                      <dt className="type-label text-muted">Latest</dt>
                      <dd className="font-semibold tabular-nums">{t.latest?.formatted ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="type-label text-muted">Best</dt>
                      <dd className="font-semibold tabular-nums">{t.bestFormatted}</dd>
                    </div>
                    <div>
                      <dt className="type-label text-muted">Age median</dt>
                      <dd className="tabular-nums">{t.median ?? "—"}</dd>
                    </div>
                  </dl>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <BandChip band={t.latest?.band ?? null} percentile={t.latest?.percentile} />
                  <TrendMark direction={t.trend.direction} showLabel />
                  {t.trend.changePct !== null ? (
                    <span className="type-small text-muted tabular-nums">
                      {t.trend.changePct > 0 ? "+" : ""}
                      {t.trend.changePct}% over {t.trend.points} results
                    </span>
                  ) : null}
                </div>
              </DrawerSection>
            ))}
            {q.data.tests.length === 0 ? <EmptyNote title="No tests recorded yet" /> : null}
          </div>
        </ResourceDrawer>
      )}
    </RouteDrawer>
  );
}

// --- PB approvals -------------------------------------------------------------------------------

function Approvals() {
  const q = usePbSuggestions();
  const [show, setShow] = useState<"pending" | "all">("pending");
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <RowsSkeleton label="Loading suggestions" rows={5} />;
  const rows = q.data.filter((s) => show === "all" || s.status === "pending");
  return (
    <div className="space-y-3">
      <p className="type-small max-w-prose text-muted">
        A personal best proposes a player-card change — a swim time moves the lane card, a sprint or
        agility PB nudges a rating (at most 5 points). Nothing changes until the athlete&apos;s
        coach approves; if the card moved meanwhile, the approval is refused.
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant={show === "pending" ? "secondary" : "ghost"}
          onPress={() => setShow("pending")}
        >
          Pending
        </Button>
        <Button
          size="sm"
          variant={show === "all" ? "secondary" : "ghost"}
          onPress={() => setShow("all")}
        >
          All
        </Button>
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyNote title="Nothing to review">New personal bests appear here.</EmptyNote>
        </Card>
      ) : (
        <ul className="space-y-2">
          {rows.map((s) => (
            <SuggestionRow key={s.id} s={s} />
          ))}
        </ul>
      )}
    </div>
  );
}

function SuggestionRow({ s }: { s: PbSuggestionView }) {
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
      toast.success(
        decision === "approve" ? `${s.athleteName}'s card updated` : "Suggestion rejected",
      );
      setRejecting(false);
    } catch (e) {
      toast.danger(e instanceof Error ? e.message : "Couldn't save");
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
            <p className="text-sm">
              {s.attributeLabel}:{" "}
              <FromTo
                from={<span className="tabular-nums">{fmt(s.from)}</span>}
                to={<span className="font-semibold tabular-nums">{fmt(s.to)}</span>}
              />
            </p>
            <p className="type-small text-muted">
              {s.source === "gala" ? "Gala · " : ""}
              {s.testLabel} — {s.basis}
            </p>
            {s.status !== "pending" ? (
              <p className="type-small text-muted">
                {s.status === "approved" ? "Approved" : "Rejected"}
                {s.decidedByName ? ` by ${s.decidedByName}` : ""}
                {s.note ? ` — “${s.note}”` : ""}
              </p>
            ) : null}
          </div>
          {s.status === "pending" ? (
            s.canDecide ? (
              <div className="flex gap-2">
                <Button isPending={decide.isPending} size="sm" onPress={() => void run("approve")}>
                  <CircleCheck aria-hidden className="size-4" />
                  Approve
                </Button>
                <Button size="sm" variant="secondary" onPress={() => setRejecting((v) => !v)}>
                  <CircleXmark aria-hidden className="size-4" />
                  Reject
                </Button>
              </div>
            ) : (
              <span className="type-small text-muted">Waiting for the coach</span>
            )
          ) : null}
        </div>
        {rejecting ? (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <TextField className="min-w-60 flex-1" value={note} onChange={setNote}>
              <Input aria-label="Why reject" placeholder="Why? (the coach log keeps it)" />
            </TextField>
            <Button
              isDisabled={!note.trim()}
              size="sm"
              variant="danger-soft"
              onPress={() => void run("reject")}
            >
              Reject suggestion
            </Button>
          </div>
        ) : null}
      </Card>
    </li>
  );
}

// --- norms --------------------------------------------------------------------------------------

function Norms() {
  const [testKey, setTestKey] = useState<string>("sprint_20m");
  const q = useNormTable(testKey);
  const [gender, setGender] = useState<"male" | "female">("male");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <PickSelect
          label="Test"
          options={Object.values(PERFORMANCE_TESTS).map((t) => ({ id: t.key, label: t.label }))}
          value={testKey}
          onChange={setTestKey}
        />
        <PickSelect
          className="w-full sm:w-40"
          label="Gender"
          options={[
            { id: "male", label: "Boys / men" },
            { id: "female", label: "Girls / women" },
          ]}
          value={gender}
          onChange={(v) => setGender(v as "male" | "female")}
        />
      </div>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <RowsSkeleton label="Loading norms" rows={8} />
      ) : (
        <>
          <p className="type-small text-muted">
            {q.data.source}. Percentiles are performance percentiles — P90 is better than 90% of
            peers
            {q.data.test.lowerIsBetter ? " (so the P90 time is the fastest)" : ""}.
          </p>
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label={`${q.data.test.label} norms`} className="min-w-[560px]">
                <Table.Header>
                  <Table.Column isRowHeader>Age</Table.Column>
                  <Table.Column>P10</Table.Column>
                  <Table.Column>P25</Table.Column>
                  <Table.Column>P50</Table.Column>
                  <Table.Column>P75</Table.Column>
                  <Table.Column>P90</Table.Column>
                </Table.Header>
                <Table.Body>
                  {q.data.rows
                    .filter((r) => r.gender === gender)
                    .map((r) => (
                      <Table.Row key={r.age} id={String(r.age)}>
                        <Table.Cell className="tabular-nums">{r.age}</Table.Cell>
                        {([r.p10, r.p25, r.p50, r.p75, r.p90] as const).map((v, i) => (
                          <Table.Cell key={i} className="tabular-nums">
                            {formatTestValue(q.data.test, v)}
                          </Table.Cell>
                        ))}
                      </Table.Row>
                    ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        </>
      )}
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
  teams: readonly { id: string; label: string }[];
  today: string;
}

const cellKey = (athleteId: string, testKey: string) => `${athleteId}:${testKey}`;

function parseGrid(values: RecordValues) {
  const rows: { athleteId: Id<"athlete">; testKey: string; value: number }[] = [];
  const errors: Record<string, string> = {};
  for (const [k, rawValue] of Object.entries(values.grid)) {
    const raw = rawValue.trim();
    if (!raw) continue;
    const [athleteId, testKey] = k.split(":") as [string, string];
    const t = PERFORMANCE_TESTS[testKey as keyof typeof PERFORMANCE_TESTS];
    if (!t) continue;
    const v = parseTestValue(t, raw);
    const why = v === null ? `Couldn't read "${raw}"` : validateTestValue(t, v);
    if (why) errors[k] = `${values.names[athleteId] ?? "Athlete"} · ${t.short}: ${why}`;
    else rows.push({ athleteId: athleteId as Id<"athlete">, testKey, value: v! });
  }
  return { rows, errors };
}

const recordFlow = defineCreateFlow<RecordValues, RecordData>({
  id: "development.record-tests",
  resource: "performance-tests",
  tier: "focus",
  module: "M11",
  title: "Record test results",
  description: "Pick the team and day, then fill the grid. Leave a cell empty for anyone absent.",
  submitLabel: "Save results",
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
      title: "Session",
      fields: (d) => [
        {
          kind: "select",
          name: "teamId",
          label: "Team",
          required: true,
          options: d.teams.map((t) => ({ id: t.id, label: t.label })),
        },
        {
          kind: "date",
          name: "testedOn",
          label: "Test day",
          required: true,
          validate: (v) =>
            typeof v === "string" && v > d.today ? "Pick today or an earlier day" : null,
        },
        { kind: "text", name: "title", label: "Session name", placeholder: "Term 1 testing" },
      ],
    },
    {
      id: "grid",
      title: "Results",
      render: ({ values, set, errors, showErrors }) => (
        <ResultsGrid
          errors={showErrors ? errors : {}}
          values={values}
          onChange={(grid) => set("grid", grid)}
          onNames={(names) => set("names", names)}
        />
      ),
      validate: (values) => {
        const { rows, errors } = parseGrid(values);
        if (rows.length === 0 && Object.keys(errors).length === 0)
          return { grid: "Enter at least one result" };
        return errors;
      },
      summarize: (values) => [{ label: "Results", value: parseGrid(values).rows.length }],
    },
  ],
});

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
  const board = useTeamTestBoard(values.teamId as Id<"team"> | null);
  const roster = board.data?.rows ?? [];
  const tests = board.data?.tests ?? [];
  const namesKey = roster.map((r) => r.athleteId).join(",");
  useEffect(() => {
    if (roster.length) onNames(Object.fromEntries(roster.map((r) => [r.athleteId, r.name])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [namesKey]);
  if (board.isError) return <ErrorNote error={board.error} onRetry={() => void board.refetch()} />;
  if (board.isPending) return <RowsSkeleton label="Loading the squad" rows={6} />;
  if (roster.length === 0) return <EmptyNote title="This team has no athletes" />;
  const list = Object.values(errors);
  return (
    <div className="space-y-3">
      <p className="type-small text-muted">
        {board.data.team.name}: the {sport(board.data.team.sportKey).name.toLowerCase()} battery for{" "}
        {board.data.team.ageGroup}. Swim times as <span className="font-mono">m:ss.hh</span> or
        seconds; the rest in the unit shown.
      </p>
      <div className="overflow-x-auto rounded-md border border-separator">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="bg-surface-secondary">
              <th className="px-3 py-2 text-start font-medium" scope="col">
                Athlete
              </th>
              {tests.map((t) => (
                <th key={t.key} className="px-2 py-2 text-start font-medium" scope="col">
                  {t.short}{" "}
                  <span className="font-normal text-muted">
                    {t.format === "swim_time" ? "m:ss.hh" : t.unit}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roster.map((a) => (
              <tr key={a.athleteId} className="border-t border-separator">
                <th className="px-3 py-1.5 text-start font-normal" scope="row">
                  {a.name}
                </th>
                {tests.map((t) => {
                  const k = cellKey(a.athleteId, t.key);
                  const last = a.cells[t.key];
                  return (
                    <td key={t.key} className="px-2 py-1.5">
                      <TextField
                        aria-label={`${a.name} ${t.label}`}
                        isInvalid={!!errors[k]}
                        value={values.grid[k] ?? ""}
                        onChange={(v) => onChange({ ...values.grid, [k]: v })}
                      >
                        <Input
                          className="w-24 tabular-nums"
                          inputMode="decimal"
                          placeholder={last?.latest != null ? last.formatted : ""}
                        />
                      </TextField>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length ? (
        <ul className="type-small space-y-0.5 text-danger" role="alert">
          {list.slice(0, 6).map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function RecordResultsRoute() {
  const teams = useAdminTeams();
  const record = useRecordTestResults();
  const [params] = useSearchParams();
  const preset = params.get("team");
  const data = useMemo((): RecordData | undefined => {
    if (!teams.data) return undefined;
    const list = teams.data.map((r) => ({
      id: r.team.id,
      label: `${r.team.name} · ${sport(r.team.sportKey).name}`,
    }));
    return {
      teams: preset
        ? [...list.filter((t) => t.id === preset), ...list.filter((t) => t.id !== preset)]
        : list,
      today: new Date().toISOString().slice(0, 10),
    };
  }, [teams.data, preset]);

  return (
    <CreateFlow
      data={data}
      flow={recordFlow}
      onSubmit={async (v: RecordValues) => {
        const { rows } = parseGrid(v);
        const out = await record.mutateAsync({
          teamId: v.teamId as Id<"team">,
          testedOn: v.testedOn!,
          title: v.title.trim() || undefined,
          results: rows,
        });
        toast.success(`${rows.length} results saved`, {
          description: out.personalBests.length
            ? `${out.personalBests.length} personal best${out.personalBests.length === 1 ? "" : "s"}${
                out.suggestions
                  ? ` · ${out.suggestions} card suggestion${out.suggestions === 1 ? "" : "s"} to review`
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
