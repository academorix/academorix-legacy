import type {
  CompetitionDetail,
  FixtureDetail,
  FixtureView,
  StandingRowView,
} from "@academorix/api";
import {
  useAdminTeams,
  useCompetition,
  useCompetitions,
  useCreateCompetition,
  useEnterFixtureResult,
  useFixture,
  useFixtures,
  useSessionStudio,
} from "@academorix/api/react";
import {
  COMPETITION_FORMAT_LABEL,
  GALA_EVENTS,
  REGISTRY_SPORTS,
  sport,
  type CompetitionFormat,
  type FixtureResult,
  type GalaSwim,
  type Id,
  type SportKey,
} from "@academorix/domain";
import { ArrowUpRightFromSquare, Plus } from "@gravity-ui/icons";
import { Button, Card, Chip, Input, Table, TextField, toast } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { KpiStrip, MetricKpi } from "../analytics";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { ALL, FilterSelect } from "../filters";
import { formatDate, formatTime } from "../format";
import { PageShell, PageTabs, ViewSegment } from "../layout";
import { EmptyNote, ErrorNote, RowsSkeleton } from "../ui";
import { PickSelect } from "../development/kit";

/*
 * Competition
 *   /competition                     competitions (league / cup / gala / tournament) · New competition
 *   /competition/new                 stepped create (focus flow): details → teams → schedule → review
 *   /competition/:competitionId      rounds, table / bracket, entries (drawer xl)
 *   /competition/fixtures            fixtures & results (filters: competition, team, when)
 *   /competition/fixtures/:fixtureId fixture drawer: result entry (score + scorers, sets, gala swims), lineup
 *   /competition/standings           tables with the sport's points rule and tie-breakers; cups as a bracket
 * Our fixtures are match events on the schedule; lineups come from Coach Studio.
 */

const whenLabel = (iso: string) => `${formatDate(iso.slice(0, 10))} · ${formatTime(iso)}`;

function OutcomeChip({ f }: { f: Pick<FixtureView, "outcome" | "status"> }) {
  if (f.status === "postponed")
    return (
      <Chip color="warning" size="sm" variant="soft">
        <Chip.Label>Postponed</Chip.Label>
      </Chip>
    );
  if (!f.outcome) return null;
  const tone = f.outcome === "win" ? "success" : f.outcome === "loss" ? "danger" : "default";
  return (
    <Chip color={tone} size="sm" variant="soft">
      <Chip.Label>{f.outcome === "win" ? "W" : f.outcome === "loss" ? "L" : "D"}</Chip.Label>
    </Chip>
  );
}

function Side({ name, ours }: { name: string; ours: boolean }) {
  return <span className={clsx(ours && "font-semibold")}>{name}</span>;
}

// --- competitions list ---------------------------------------------------------------------------

export function CompetitionsView() {
  const q = useCompetitions();
  const navigate = useNavigate();
  const rows = q.data ?? [];
  // Loading → skeleton; failed → "—".
  const figure = (v: number | null) => (q.data ? v : q.isPending ? undefined : null);
  return (
    <PageShell
      actions={
        <Button onPress={() => void navigate("new")}>
          <Plus aria-hidden className="size-4" />
          New competition
        </Button>
      }
      description="Leagues, cups, galas and tournaments your teams play in. Fixtures sync to the schedule as match events."
      title="Competitions"
      variant="list"
    >
      <div className="space-y-5">
        <KpiStrip label="Competitions figures">
          <MetricKpi
            label="Active"
            value={figure(rows.filter((c) => c.status === "active").length)}
          />
          <MetricKpi
            label="Fixtures played"
            value={figure(rows.reduce((n, c) => n + c.played, 0))}
          />
          <MetricKpi
            label="Still to play"
            value={figure(rows.reduce((n, c) => n + c.fixtures - c.played, 0))}
          />
          <MetricKpi
            label="Best table position"
            value={figure(
              rows
                .map((c) => c.ourPosition)
                .filter((p): p is number => p !== null)
                .sort((a, b) => a - b)[0] ?? null,
            )}
          />
        </KpiStrip>
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isPending ? (
          <RowsSkeleton label="Loading competitions" rows={4} />
        ) : rows.length === 0 ? (
          <Card>
            <EmptyNote title="No competitions yet" />
          </Card>
        ) : (
          <Table>
            <Table.ScrollContainer>
              <Table.Content
                aria-label="Competitions"
                className="min-w-[760px]"
                onRowAction={(k) => void navigate(String(k))}
              >
                <Table.Header>
                  <Table.Column isRowHeader>Competition</Table.Column>
                  <Table.Column>Format</Table.Column>
                  <Table.Column>Our teams</Table.Column>
                  <Table.Column>Played</Table.Column>
                  <Table.Column>Position</Table.Column>
                  <Table.Column>Next</Table.Column>
                </Table.Header>
                <Table.Body>
                  {rows.map((c) => (
                    <Table.Row key={c.id} id={c.id}>
                      <Table.Cell>
                        <span className="font-semibold">{c.name}</span>
                        <span className="type-small block text-muted">
                          {sport(c.sportKey).name} · {c.ageGroup} · {c.organiser}
                        </span>
                      </Table.Cell>
                      <Table.Cell>{COMPETITION_FORMAT_LABEL[c.format]}</Table.Cell>
                      <Table.Cell>{c.ourTeams.map((t) => t.name).join(", ")}</Table.Cell>
                      <Table.Cell className="tabular-nums">
                        {c.played} / {c.fixtures}
                      </Table.Cell>
                      <Table.Cell className="tabular-nums">{c.ourPosition ?? "—"}</Table.Cell>
                      <Table.Cell>
                        {c.nextFixture ? (
                          <span className="type-small">
                            {c.nextFixture.away
                              ? `${c.nextFixture.home.name} v ${c.nextFixture.away.name}`
                              : c.nextFixture.roundLabel}
                            <span className="block text-muted">
                              {whenLabel(c.nextFixture.startsAt)}
                            </span>
                          </span>
                        ) : (
                          <span className="type-small text-muted">—</span>
                        )}
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </div>
    </PageShell>
  );
}

// --- competition drawer --------------------------------------------------------------------------

export function CompetitionDetailRoute() {
  const { competitionId } = useParams();
  const q = useCompetition(competitionId as Id<"competition">);
  return (
    <RouteDrawer ariaLabel="Competition" size="xl">
      {q.isError ? (
        <ResourceDrawer cancelLabel="Close" title="Competition">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer cancelLabel="Close" title="Competition">
          <RowsSkeleton label="Loading competition" rows={8} />
        </ResourceDrawer>
      ) : (
        <CompetitionDetailBody d={q.data} />
      )}
    </RouteDrawer>
  );
}

function CompetitionDetailBody({ d }: { d: CompetitionDetail }) {
  const c = d.competition;
  const [tab, setTab] = useState<string>(d.standings ? "table" : "rounds");
  return (
    <ResourceDrawer
      cancelLabel="Close"
      meta={
        <>
          <Chip size="sm" variant="soft">
            <Chip.Label>{COMPETITION_FORMAT_LABEL[c.format]}</Chip.Label>
          </Chip>
          <Chip size="sm" variant="soft">
            <Chip.Label>{sport(c.sportKey).name}</Chip.Label>
          </Chip>
        </>
      }
      subtitle={`${c.organiser} · ${c.ageGroup} · from ${formatDate(c.startsOn)}`}
      title={c.name}
    >
      <PageTabs
        ariaLabel="Competition views"
        value={tab}
        onChange={(k) => setTab(String(k))}
        tabs={[
          { id: "table", label: "Table" },
          { id: "rounds", label: <>{c.format === "cup" ? "Bracket" : "Rounds"}</> },
          { id: "entries", label: "Entries" },
        ]}
      >
        {d.standings ? (
          <PageTabs.Panel className="pt-4" id="table">
            <StandingsTable d={d} />
          </PageTabs.Panel>
        ) : null}
        <PageTabs.Panel className="pt-4" id="rounds">
          {c.format === "cup" ? <Bracket d={d} /> : <Rounds d={d} />}
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="entries">
          <ul className="divide-y divide-separator">
            {d.entries.map((e) => (
              <li key={e.id} className="flex items-center gap-2 py-2 text-sm">
                <span className="w-6 text-muted tabular-nums">{e.seed}</span>
                <Side name={e.name} ours={e.ours} />
                {e.ours ? (
                  <Chip color="accent" size="sm" variant="soft">
                    <Chip.Label>Our team</Chip.Label>
                  </Chip>
                ) : null}
              </li>
            ))}
          </ul>
        </PageTabs.Panel>
      </PageTabs>
    </ResourceDrawer>
  );
}

function FixtureLine({ f }: { f: FixtureView }) {
  return (
    <Link
      className="flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-secondary"
      to={`/competition/fixtures/${f.id}`}
    >
      <span className="type-small w-36 shrink-0 text-muted">{whenLabel(f.startsAt)}</span>
      {f.away ? (
        <span className="min-w-0 flex-1">
          <Side name={f.home.name} ours={f.home.ours} /> <span className="text-muted">v</span>{" "}
          <Side name={f.away.name} ours={f.away.ours} />
        </span>
      ) : (
        <span className="min-w-0 flex-1">
          {f.format === "gala" ? `${f.roundLabel} · ${f.venue}` : `${f.home.name} (bye)`}
        </span>
      )}
      <span className="font-semibold tabular-nums">
        {f.scoreLabel ?? (f.status === "completed" && f.format === "gala" ? "Results in" : "")}
      </span>
      <OutcomeChip f={f} />
    </Link>
  );
}

function Rounds({ d }: { d: CompetitionDetail }) {
  return (
    <div className="space-y-4">
      {d.rounds.map((r) => (
        <section key={r.round} aria-label={r.label}>
          <h3 className="type-label mb-1 text-muted">{r.label}</h3>
          <div>
            {r.fixtures.map((f) => (
              <FixtureLine key={f.id} f={f} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Bracket({ d }: { d: CompetitionDetail }) {
  return (
    <div className="space-y-3">
      {d.rules.decider ? (
        <p className="type-small text-muted">
          Level ties are decided by {d.rules.decider.toLowerCase()}.
        </p>
      ) : null}
      <div className="flex gap-4 overflow-x-auto pb-2">
        {d.rounds.map((r) => (
          <section key={r.round} aria-label={r.label} className="w-64 shrink-0 space-y-2">
            <h3 className="type-label text-muted">{r.label}</h3>
            {r.fixtures.map((f) => (
              <Link key={f.id} className="block" to={`/competition/fixtures/${f.id}`}>
                <Card className="space-y-1 p-3 text-sm hover:bg-surface-secondary">
                  {[f.home, f.away].map((s, i) =>
                    s ? (
                      <p key={i} className="flex items-center justify-between gap-2">
                        <Side name={s.name} ours={s.ours} />
                        {f.result?.kind === "score" ? (
                          <span className="tabular-nums">
                            {i === 0 ? f.result.home : f.result.away}
                          </span>
                        ) : null}
                      </p>
                    ) : (
                      <p key={i} className="type-small text-muted">
                        Bye
                      </p>
                    ),
                  )}
                  <p className="type-small text-muted">
                    {f.status === "completed" ? (f.scoreLabel ?? "Through") : whenLabel(f.startsAt)}
                  </p>
                </Card>
              </Link>
            ))}
          </section>
        ))}
        {d.rounds.length < Math.log2(Math.max(2, d.entries.length)) ? (
          <section aria-label="Later rounds" className="w-64 shrink-0">
            <h3 className="type-label text-muted">Next rounds</h3>
            <p className="type-small mt-2 text-muted">
              Drawn from the winners once every tie is decided.
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function StandingsTable({ d }: { d: CompetitionDetail }) {
  const cfg = sport(d.competition.sportKey).competition;
  const rows = d.standings ?? [];
  const gala = d.competition.format === "gala";
  return (
    <div className="space-y-3">
      <p className="type-small text-muted">
        {d.rules.points}
        {d.rules.tieBreakers.length ? ` · ties: ${d.rules.tieBreakers.join(", then ")}` : ""}
      </p>
      <Table>
        <Table.ScrollContainer>
          <Table.Content aria-label={`${d.competition.name} table`} className="min-w-[560px]">
            <Table.Header>
              <Table.Column isRowHeader>#</Table.Column>
              <Table.Column>Team</Table.Column>
              {gala ? (
                <>
                  <Table.Column>Swims</Table.Column>
                  <Table.Column>Wins</Table.Column>
                  <Table.Column>Points</Table.Column>
                </>
              ) : (
                <>
                  <Table.Column>P</Table.Column>
                  <Table.Column>W</Table.Column>
                  {cfg.points.draw !== null ? <Table.Column>D</Table.Column> : null}
                  <Table.Column>L</Table.Column>
                  <Table.Column>{cfg.forLabel}</Table.Column>
                  <Table.Column>{cfg.againstLabel}</Table.Column>
                  <Table.Column>+/−</Table.Column>
                  <Table.Column>Pts</Table.Column>
                  <Table.Column>Form</Table.Column>
                </>
              )}
            </Table.Header>
            <Table.Body>
              {rows.map((r) => (
                <StandingRow key={r.entryId} r={r} gala={gala} draws={cfg.points.draw !== null} />
              ))}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    </div>
  );
}

function StandingRow({ r, gala, draws }: { r: StandingRowView; gala: boolean; draws: boolean }) {
  return (
    <Table.Row id={r.entryId} className={clsx(r.ours && "bg-(--accent)/5")}>
      <Table.Cell className="tabular-nums">
        {r.position}
        {r.tied ? "=" : ""}
      </Table.Cell>
      <Table.Cell>
        <Side name={r.name} ours={r.ours} />
      </Table.Cell>
      {gala ? (
        <>
          <Table.Cell className="tabular-nums">{r.played}</Table.Cell>
          <Table.Cell className="tabular-nums">{r.firstPlaces}</Table.Cell>
          <Table.Cell className="font-semibold tabular-nums">{r.points}</Table.Cell>
        </>
      ) : (
        <>
          <Table.Cell className="tabular-nums">{r.played}</Table.Cell>
          <Table.Cell className="tabular-nums">{r.won}</Table.Cell>
          {draws ? <Table.Cell className="tabular-nums">{r.drawn}</Table.Cell> : null}
          <Table.Cell className="tabular-nums">{r.lost}</Table.Cell>
          <Table.Cell className="tabular-nums">{r.for}</Table.Cell>
          <Table.Cell className="tabular-nums">{r.against}</Table.Cell>
          <Table.Cell className="tabular-nums">{r.diff > 0 ? `+${r.diff}` : r.diff}</Table.Cell>
          <Table.Cell className="font-semibold tabular-nums">{r.points}</Table.Cell>
          <Table.Cell>
            <span className="flex gap-0.5" aria-label={`Form ${r.form.join(" ")}`}>
              {r.form.map((f, i) => (
                <span
                  key={i}
                  aria-hidden
                  className={clsx(
                    "flex size-5 items-center justify-center rounded-sm text-[10px] font-semibold",
                    f === "W"
                      ? "bg-success/20 text-success"
                      : f === "L"
                        ? "bg-danger/15 text-danger"
                        : "bg-surface-secondary text-muted",
                  )}
                >
                  {f}
                </span>
              ))}
            </span>
          </Table.Cell>
        </>
      )}
    </Table.Row>
  );
}

// --- standings page ------------------------------------------------------------------------------

export function StandingsView() {
  const list = useCompetitions();
  const [params, setParams] = useSearchParams();
  const id = (params.get("competition") ??
    list.data?.find((c) => c.format !== "cup")?.id ??
    list.data?.[0]?.id ??
    null) as Id<"competition"> | null;
  const d = useCompetition(id);
  return (
    <PageShell
      description="Tables apply each sport's points rule — football 3-1-0, basketball 2-for-a-win-1-for-a-loss, tennis on wins, galas on placing points — then its tie-breakers."
      title="Standings"
      variant="list"
    >
      <div className="space-y-5">
        {list.isError ? (
          <ErrorNote error={list.error} />
        ) : (
          <PickSelect
            className="w-full sm:w-80"
            label="Competition"
            options={(list.data ?? []).map((c) => ({
              id: c.id,
              label: `${c.name} · ${COMPETITION_FORMAT_LABEL[c.format]}`,
            }))}
            value={id}
            onChange={(v) => setParams({ competition: v }, { replace: true })}
          />
        )}
        {d.isError ? (
          <ErrorNote error={d.error} onRetry={() => void d.refetch()} />
        ) : !id || d.isPending ? (
          <RowsSkeleton label="Loading table" rows={6} />
        ) : d.data.standings ? (
          <StandingsTable d={d.data} />
        ) : (
          <Bracket d={d.data} />
        )}
      </div>
    </PageShell>
  );
}

// --- fixtures page -------------------------------------------------------------------------------

export function FixturesView() {
  const [competition, setCompetition] = useState(ALL);
  const [team, setTeam] = useState(ALL);
  const [when, setWhen] = useState<"upcoming" | "results">("upcoming");
  const list = useCompetitions();
  const teams = useAdminTeams();
  const q = useFixtures({
    when,
    competitionId: competition === ALL ? undefined : (competition as Id<"competition">),
    teamId: team === ALL ? undefined : (team as Id<"team">),
    oursOnly: false,
  });
  const navigate = useNavigate();
  const filters = (
    <>
      <FilterSelect
        allLabel="All competitions"
        label="Competition"
        options={(list.data ?? []).map((c) => ({ id: c.id, label: c.name }))}
        value={competition}
        onChange={setCompetition}
      />
      <FilterSelect
        allLabel="All teams"
        label="Team"
        options={(teams.data ?? []).map((r) => ({ id: r.team.id, label: r.team.name }))}
        value={team}
        onChange={setTeam}
      />
    </>
  );
  return (
    <PageShell
      description="Every fixture and result. Coaches enter scores and scorers (or gala times) — the schedule's match event and the table update with them."
      filterCount={(competition !== ALL ? 1 : 0) + (team !== ALL ? 1 : 0)}
      filters={filters}
      title="Fixtures"
      variant="list"
    >
      <div className="space-y-4">
        <ViewSegment
          ariaLabel="Fixtures"
          options={[
            { id: "upcoming", label: "Upcoming" },
            { id: "results", label: "Results" },
          ]}
          value={when}
          onChange={setWhen}
        />
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isPending ? (
          <RowsSkeleton label="Loading fixtures" rows={8} />
        ) : q.data.length === 0 ? (
          <Card>
            <EmptyNote title={when === "upcoming" ? "No fixtures to come" : "No results yet"} />
          </Card>
        ) : (
          <Table>
            <Table.ScrollContainer>
              <Table.Content
                aria-label="Fixtures"
                className="min-w-[760px]"
                onRowAction={(k) => void navigate(String(k))}
              >
                <Table.Header>
                  <Table.Column isRowHeader>Fixture</Table.Column>
                  <Table.Column>Competition</Table.Column>
                  <Table.Column>When</Table.Column>
                  <Table.Column>Venue</Table.Column>
                  <Table.Column>Result</Table.Column>
                </Table.Header>
                <Table.Body>
                  {q.data.map((f) => (
                    <Table.Row key={f.id} id={f.id}>
                      <Table.Cell>
                        {f.away ? (
                          <>
                            <Side name={f.home.name} ours={f.home.ours} />{" "}
                            <span className="text-muted">v</span>{" "}
                            <Side name={f.away.name} ours={f.away.ours} />
                          </>
                        ) : (
                          <span className="font-semibold">{f.roundLabel}</span>
                        )}
                      </Table.Cell>
                      <Table.Cell>
                        {f.competitionName}
                        <span className="type-small block text-muted">{f.roundLabel}</span>
                      </Table.Cell>
                      <Table.Cell>{whenLabel(f.startsAt)}</Table.Cell>
                      <Table.Cell className="type-small">{f.venue}</Table.Cell>
                      <Table.Cell>
                        <span className="flex items-center gap-2">
                          <span className="font-semibold tabular-nums">
                            {f.scoreLabel ?? (f.status === "completed" ? "✓" : "")}
                          </span>
                          <OutcomeChip f={f} />
                          {f.status === "scheduled" &&
                          f.canEnterResult &&
                          Date.parse(f.startsAt) < Date.now() ? (
                            <Chip color="warning" size="sm" variant="soft">
                              <Chip.Label>Result due</Chip.Label>
                            </Chip>
                          ) : null}
                        </span>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </div>
    </PageShell>
  );
}

// --- fixture drawer + result entry ---------------------------------------------------------------

export function FixtureDetailRoute() {
  const { fixtureId } = useParams();
  const q = useFixture(fixtureId as Id<"fixture">);
  return (
    <RouteDrawer ariaLabel="Fixture" size="lg">
      {q.isError ? (
        <ResourceDrawer cancelLabel="Close" title="Fixture">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer cancelLabel="Close" title="Fixture">
          <RowsSkeleton label="Loading fixture" rows={6} />
        </ResourceDrawer>
      ) : (
        <FixtureBody key={`${q.data.id}:${q.data.version}`} f={q.data} />
      )}
    </RouteDrawer>
  );
}

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

function FixtureBody({ f }: { f: FixtureDetail }) {
  const enter = useEnterFixtureResult();
  const studio = useSessionStudio(f.eventId);
  const gala = f.format === "gala";
  const sets = sport(f.sportKey).competition.result === "sets";
  const started = Date.parse(f.startsAt) <= Date.now();
  const canEnter = f.canEnterResult && started && f.status !== "cancelled";

  const [home, setHome] = useState(f.result?.kind === "score" ? String(f.result.home) : "");
  const [away, setAway] = useState(f.result?.kind === "score" ? String(f.result.away) : "");
  const [dHome, setDHome] = useState(
    f.result?.kind === "score" && f.result.decider ? String(f.result.decider.home) : "",
  );
  const [dAway, setDAway] = useState(
    f.result?.kind === "score" && f.result.decider ? String(f.result.decider.away) : "",
  );
  const [setRows, setSetRows] = useState<string[][]>(
    f.result?.kind === "sets"
      ? f.result.sets.map((s) => [String(s.home), String(s.away)])
      : [
          ["", ""],
          ["", ""],
          ["", ""],
        ],
  );
  const [scorers, setScorers] = useState<Record<string, string>>(
    Object.fromEntries(f.scorers.map((s) => [s.athleteId, String(s.count)])),
  );
  const [swims, setSwims] = useState<Record<string, string>>(
    Object.fromEntries(
      f.swims
        .filter((s) => s.athleteId)
        .map((s) => [`${s.eventKey}:${s.athleteId}`, s.timeS === null ? "DQ" : String(s.timeS)]),
    ),
  );
  const [error, setError] = useState<string | null>(null);

  // Unsaved result entry: closing the drawer or navigating away asks first. Blank cells
  // don't count, so an untouched (or cleared back) form stays clean.
  const snapshot = resultSnapshot({ home, away, dHome, dAway, setRows, scorers, swims });
  const [saved, setSaved] = useState(snapshot);
  const isDirty = canEnter && snapshot !== saved;

  const ourEntry = f.home.ours ? f.home.entryId : f.away?.ours ? f.away.entryId : null;
  const level = home !== "" && home === away;

  const save = async () => {
    setError(null);
    try {
      let result: FixtureResult | undefined;
      let galaSwims: GalaSwim[] | undefined;
      if (gala) {
        // Keep the other clubs' swims; replace ours with what's typed here.
        const others = f.swims
          .filter((s) => s.entryId !== ourEntry)
          .map(({ eventKey, entryId, athleteId, swimmerName, timeS }) => ({
            eventKey,
            entryId,
            athleteId,
            swimmerName,
            timeS,
          }));
        const ours: GalaSwim[] = [];
        for (const [k, raw] of Object.entries(swims)) {
          if (!raw.trim()) continue;
          const [eventKey, athleteId] = k.split(":") as [string, string];
          const r = f.roster.find((x) => x.athleteId === athleteId);
          const t = raw.trim().toUpperCase() === "DQ" ? null : parseTime(raw);
          if (t === undefined)
            throw new Error(`Couldn't read ${raw} for ${r?.name ?? "a swimmer"}`);
          ours.push({
            eventKey,
            entryId: ourEntry!,
            athleteId: athleteId as Id<"athlete">,
            swimmerName: r?.name ?? "",
            timeS: t,
          });
        }
        galaSwims = [...others, ...ours];
      } else if (sets) {
        const filled = setRows.filter((r) => r[0] !== "" || r[1] !== "");
        result = {
          kind: "sets",
          sets: filled.map(([h, a]) => ({ home: num(h ?? ""), away: num(a ?? "") })),
        };
      } else {
        result = {
          kind: "score",
          home: num(home),
          away: num(away),
          decider:
            level && (dHome !== "" || dAway !== "") ? { home: num(dHome), away: num(dAway) } : null,
        };
      }
      const out = await enter.mutateAsync({
        fixtureId: f.id,
        version: f.version,
        result,
        swims: galaSwims,
        scorers: Object.entries(scorers)
          .filter(([, v]) => Number(v) > 0)
          .map(([athleteId, v]) => ({ athleteId: athleteId as Id<"athlete">, count: Number(v) })),
      });
      setSaved(snapshot);
      toast.success("Result saved", {
        description: out.personalBests.length
          ? `${out.personalBests.length} personal best${out.personalBests.length === 1 ? "" : "s"} — card suggestions queued for review`
          : "The schedule and the table are updated.",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the result");
    }
  };

  return (
    <ResourceDrawer
      cancelLabel="Close"
      meta={
        <>
          <Chip size="sm" variant="soft">
            <Chip.Label>{f.roundLabel}</Chip.Label>
          </Chip>
          <OutcomeChip f={f} />
        </>
      }
      primary={
        f.canEnterResult
          ? {
              label: f.status === "completed" ? "Update result" : "Save result",
              onPress: () => void save(),
              isPending: enter.isPending,
              isDisabled: !canEnter,
              access: { resource: "fixture-results", action: "edit" },
            }
          : undefined
      }
      subtitle={`${f.competitionName} · ${whenLabel(f.startsAt)}`}
      title={f.away ? `${f.home.name} v ${f.away.name}` : `${f.competitionName} — ${f.roundLabel}`}
    >
      {/* Enter doesn't save: the primary button is the only submit. */}
      <RouteOverlayForm
        className="space-y-6"
        id="fixture-result"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <DrawerFacts
          items={[
            { label: "Venue", value: f.venue },
            {
              label: "Result",
              value: f.scoreLabel ?? (f.status === "completed" ? "Recorded" : "To play"),
            },
            {
              label: "Schedule",
              value: f.eventId ? (
                <Link
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                  to="/schedule?view=list"
                >
                  On the schedule{" "}
                  <ArrowUpRightFromSquare aria-hidden className="size-3 rtl:-scale-x-100" />
                </Link>
              ) : (
                "Not ours — not on the schedule"
              ),
            },
            {
              label: "Lineup",
              value: f.lineupId ? (
                <Link
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                  to={`/studio/lineups/${f.lineupId}`}
                >
                  Open in Coach Studio{" "}
                  <ArrowUpRightFromSquare aria-hidden className="size-3 rtl:-scale-x-100" />
                </Link>
              ) : studio.data?.attachable.lineups.length ? (
                <span className="type-small">
                  {studio.data.attachable.lineups.length} lineup(s) to attach in Coach Studio
                </span>
              ) : f.eventId ? (
                <Link className="text-accent hover:underline" to="/studio">
                  Build one in Coach Studio
                </Link>
              ) : (
                "—"
              ),
            },
          ]}
        />
        {!started && f.canEnterResult ? (
          <p className="type-small text-muted">
            Results can be entered once the fixture has started.
          </p>
        ) : null}
        {f.canEnterResult || f.status === "completed" ? (
          gala ? (
            <GalaEntry disabled={!canEnter} f={f} swims={swims} onChange={setSwims} />
          ) : sets ? (
            <DrawerSection title="Sets">
              <div className="space-y-2">
                {setRows.map((r, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="type-small w-12 text-muted">Set {i + 1}</span>
                    {[0, 1].map((j) => (
                      <TextField
                        key={j}
                        aria-label={`Set ${i + 1} ${j === 0 ? f.home.name : f.away?.name}`}
                        isDisabled={!canEnter}
                        value={r[j] ?? ""}
                        onChange={(v) =>
                          setSetRows((rows) =>
                            rows.map((x, k) =>
                              k === i ? (j === 0 ? [v, x[1] ?? ""] : [x[0] ?? "", v]) : x,
                            ),
                          )
                        }
                      >
                        <Input className="w-16 tabular-nums" inputMode="numeric" />
                      </TextField>
                    ))}
                  </div>
                ))}
              </div>
            </DrawerSection>
          ) : (
            <>
              <DrawerSection title="Score">
                <div className="flex flex-wrap items-end gap-3">
                  <TextField isDisabled={!canEnter} value={home} onChange={setHome}>
                    <span className="type-label">{f.home.name}</span>
                    <Input
                      aria-label={`${f.home.name} score`}
                      className="w-20 tabular-nums"
                      inputMode="numeric"
                    />
                  </TextField>
                  <span className="pb-2 text-muted">–</span>
                  <TextField isDisabled={!canEnter} value={away} onChange={setAway}>
                    <span className="type-label">{f.away?.name}</span>
                    <Input
                      aria-label={`${f.away?.name} score`}
                      className="w-20 tabular-nums"
                      inputMode="numeric"
                    />
                  </TextField>
                </div>
                {level && f.decider ? (
                  <div className="mt-3 flex flex-wrap items-end gap-3">
                    <span className="type-small w-full text-muted">
                      {f.decider} — a level tie needs a winner
                    </span>
                    <TextField isDisabled={!canEnter} value={dHome} onChange={setDHome}>
                      <Input
                        aria-label={`${f.home.name} ${f.decider}`}
                        className="w-20 tabular-nums"
                        inputMode="numeric"
                      />
                    </TextField>
                    <span className="pb-2 text-muted">–</span>
                    <TextField isDisabled={!canEnter} value={dAway} onChange={setDAway}>
                      <Input
                        aria-label={`${f.away?.name} ${f.decider}`}
                        className="w-20 tabular-nums"
                        inputMode="numeric"
                      />
                    </TextField>
                  </div>
                ) : null}
              </DrawerSection>
              {f.scorerLabel && f.roster.length ? (
                <DrawerSection title={`Scorers (${f.scorerLabel.toLowerCase()})`}>
                  <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                    {f.roster.map((r) => (
                      <label
                        key={r.athleteId}
                        className="flex items-center justify-between gap-2 text-sm"
                      >
                        <span className="truncate">
                          {r.jersey !== null ? (
                            <span className="me-1 text-muted tabular-nums">#{r.jersey}</span>
                          ) : null}
                          {r.name}
                        </span>
                        <TextField
                          aria-label={`${r.name} ${f.scorerLabel}`}
                          isDisabled={!canEnter}
                          value={scorers[r.athleteId] ?? ""}
                          onChange={(v) => setScorers((s) => ({ ...s, [r.athleteId]: v }))}
                        >
                          <Input
                            className="w-14 tabular-nums"
                            inputMode="numeric"
                            placeholder="0"
                          />
                        </TextField>
                      </label>
                    ))}
                  </div>
                </DrawerSection>
              ) : null}
            </>
          )
        ) : null}
        {error ? (
          <p className="type-small text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </RouteOverlayForm>
    </ResourceDrawer>
  );
}

/** A comparable view of the result entry: trimmed, blanks dropped, keys sorted. */
function resultSnapshot(v: {
  home: string;
  away: string;
  dHome: string;
  dAway: string;
  setRows: string[][];
  scorers: Record<string, string>;
  swims: Record<string, string>;
}): string {
  const filled = (r: Record<string, string>) =>
    Object.entries(r)
      .map(([k, x]) => [k, x.trim()] as const)
      .filter(([, x]) => x !== "")
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([
    v.home.trim(),
    v.away.trim(),
    v.dHome.trim(),
    v.dAway.trim(),
    v.setRows.map((r) => r.map((x) => x.trim())),
    filled(v.scorers),
    filled(v.swims),
  ]);
}

/** "31.42", "1:04.10" → seconds; undefined when unreadable. */
function parseTime(raw: string): number | undefined {
  const m = /^(?:(\d{1,2}):)?(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(raw.trim());
  if (!m) return undefined;
  return (
    Math.round(
      ((m[1] ? Number(m[1]) * 60 : 0) +
        Number(m[2]) +
        (m[3] ? Number(m[3].padEnd(2, "0")) / 100 : 0)) *
        100,
    ) / 100
  );
}

function GalaEntry({
  f,
  swims,
  onChange,
  disabled,
}: {
  f: FixtureDetail;
  swims: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-5">
      {f.galaEvents.map((ev) => {
        const placings = f.swims
          .filter((s) => s.eventKey === ev.key)
          .sort((a, b) => (a.place ?? 99) - (b.place ?? 99));
        return (
          <DrawerSection key={ev.key} title={ev.label}>
            {placings.length ? (
              <ol className="type-small mb-2 space-y-0.5">
                {placings.map((p, i) => (
                  <li key={i} className={clsx("flex gap-2", p.athleteId && "font-medium")}>
                    <span className="w-6 text-muted tabular-nums">{p.place ?? "—"}</span>
                    <span className="flex-1 truncate">{p.swimmerName}</span>
                    <span className="tabular-nums">{p.formatted}</span>
                    <span className="w-8 text-end text-muted tabular-nums">{p.points}</span>
                    {p.pb ? (
                      <Chip color="success" size="sm" variant="soft">
                        <Chip.Label>PB</Chip.Label>
                      </Chip>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : null}
            <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
              {f.roster.map((r) => (
                <label
                  key={r.athleteId}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="truncate">{r.name}</span>
                  <TextField
                    aria-label={`${r.name} ${ev.label} time`}
                    isDisabled={disabled}
                    value={swims[`${ev.key}:${r.athleteId}`] ?? ""}
                    onChange={(v) => onChange({ ...swims, [`${ev.key}:${r.athleteId}`]: v })}
                  >
                    <Input className="w-24 tabular-nums" placeholder="m:ss.hh" />
                  </TextField>
                </label>
              ))}
            </div>
          </DrawerSection>
        );
      })}
    </div>
  );
}

// --- new competition (focus flow) ----------------------------------------------------------------

type CompetitionValues = {
  name: string;
  sportKey: string | null;
  format: string | null;
  ageGroup: string;
  organiser: string;
  ourTeams: string[];
  otherClubs: string;
  firstFixtureAt: string | null;
  intervalDays: number | null;
  durationMin: number | null;
  venue: string;
  doubleRoundRobin: boolean;
  galaEvents: string[];
};

interface CompetitionData {
  teams: readonly { id: string; name: string; sportKey: SportKey; ageGroup: string }[];
}

const clubsOf = (v: CompetitionValues) =>
  v.otherClubs
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

const competitionFlow = defineCreateFlow<CompetitionValues, CompetitionData>({
  id: "competition.create",
  resource: "competition-admin",
  tier: "focus",
  module: "M11",
  title: "New competition",
  description:
    "A league, cup, gala or tournament. Fixtures are generated; ours go on the schedule as match events.",
  submitLabel: "Create competition",
  review: true,
  initialValues: () => ({
    name: "",
    sportKey: "football",
    format: "league",
    ageGroup: "",
    organiser: "",
    ourTeams: [],
    otherClubs: "",
    firstFixtureAt: null,
    intervalDays: 7,
    durationMin: 90,
    venue: "",
    doubleRoundRobin: false,
    galaEvents: ["50_free", "50_back", "50_breast", "50_fly"],
  }),
  steps: [
    {
      id: "details",
      title: "Details",
      fields: (_d, v) => [
        {
          kind: "text",
          name: "name",
          label: "Name",
          required: true,
          placeholder: "Dubai Junior League U10",
        },
        {
          kind: "select",
          name: "sportKey",
          label: "Sport",
          required: true,
          options: REGISTRY_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
        },
        {
          kind: "select",
          name: "format",
          label: "Format",
          required: true,
          options: sport(v.sportKey ?? "generic").competition.formats.map((f) => ({
            id: f,
            label: COMPETITION_FORMAT_LABEL[f],
          })),
        },
        { kind: "text", name: "ageGroup", label: "Age group", placeholder: "U10" },
        {
          kind: "text",
          name: "organiser",
          label: "Organiser",
          placeholder: "Leave empty if it's us",
        },
      ],
      validate: (v): Record<string, string> =>
        v.sportKey &&
        v.format &&
        !(sport(v.sportKey).competition.formats as readonly string[]).includes(v.format)
          ? { format: `${sport(v.sportKey).name} doesn't play a ${v.format}` }
          : {},
    },
    {
      id: "teams",
      title: "Teams",
      fields: (d, v) => [
        {
          kind: "multiselect",
          name: "ourTeams",
          label: "Our teams",
          required: true,
          options: d.teams
            .filter((t) => t.sportKey === v.sportKey)
            .map((t) => ({ id: t.id, label: `${t.name} · ${t.ageGroup}` })),
        },
        {
          kind: "textarea",
          name: "otherClubs",
          label: "Other clubs (one per line)",
          description: "Seeded in this order after ours for a cup.",
        },
      ],
      validate: (v): Record<string, string> => {
        const clubs = clubsOf(v);
        if (v.ourTeams.length === 0) return { ourTeams: "Enter at least one of your teams" };
        if (v.format !== "gala" && v.ourTeams.length + clubs.length < 2)
          return { otherClubs: "Add at least one other club" };
        if (new Set(clubs.map((c) => c.toLowerCase())).size !== clubs.length)
          return { otherClubs: "Each club only once" };
        return {};
      },
      summarize: (v, d) => [
        {
          label: "Our teams",
          value: v.ourTeams.map((id) => d.teams.find((t) => t.id === id)?.name ?? id).join(", "),
        },
        { label: "Other clubs", value: clubsOf(v).join(", ") || "—" },
      ],
    },
    {
      id: "schedule",
      title: "Schedule",
      fields: (_d, v) => [
        { kind: "datetime", name: "firstFixtureAt", label: "First fixture", required: true },
        {
          kind: "number",
          name: "intervalDays",
          label: "Days between rounds",
          min: 1,
          max: 60,
          required: true,
        },
        {
          kind: "number",
          name: "durationMin",
          label: "Fixture length (minutes)",
          min: 20,
          max: 600,
          required: true,
        },
        {
          kind: "text",
          name: "venue",
          label: "Our home venue",
          placeholder: "Downtown Sports Park · Pitch 1",
        },
        ...(v.format === "league"
          ? [
              {
                kind: "switch" as const,
                name: "doubleRoundRobin",
                label: "Home and away (play each other twice)",
              },
            ]
          : []),
        ...(v.format === "gala"
          ? [
              {
                kind: "multiselect" as const,
                name: "galaEvents",
                label: "Events on the programme",
                options: Object.entries(GALA_EVENTS).map(([k, e]) => ({ id: k, label: e.label })),
              },
            ]
          : []),
      ],
    },
  ],
});

export function CompetitionCreateRoute() {
  const teams = useAdminTeams();
  const create = useCreateCompetition();
  const data = useMemo(
    (): CompetitionData | undefined =>
      teams.data
        ? {
            teams: teams.data
              .filter((r) => r.team.status === "active")
              .map((r) => ({
                id: r.team.id,
                name: r.team.name,
                sportKey: r.team.sportKey,
                ageGroup: r.team.ageGroup,
              })),
          }
        : undefined,
    [teams.data],
  );
  return (
    <CreateFlow
      data={data}
      flow={competitionFlow}
      onSubmit={async (v: CompetitionValues) => {
        const first = new Date(v.firstFixtureAt!).toISOString();
        const d = await create.mutateAsync({
          name: v.name,
          format: v.format as CompetitionFormat,
          sportKey: v.sportKey as SportKey,
          ageGroup:
            v.ageGroup.trim() || (data!.teams.find((t) => t.id === v.ourTeams[0])?.ageGroup ?? ""),
          organiser: v.organiser,
          startsOn: first.slice(0, 10),
          endsOn: null,
          doubleRoundRobin: v.doubleRoundRobin,
          entries: [
            ...v.ourTeams.map((id) => ({
              name: data!.teams.find((t) => t.id === id)?.name ?? id,
              teamId: id as Id<"team">,
            })),
            ...clubsOf(v).map((name) => ({ name, teamId: null })),
          ],
          galaEvents: v.format === "gala" ? v.galaEvents : undefined,
          firstFixtureAt: first,
          intervalDays: v.intervalDays ?? 7,
          durationMin: v.durationMin ?? 90,
          venue: v.venue,
        });
        toast.success(`${d.competition.name} created`, {
          description: `${d.competition.fixtures} fixtures · ours are on the schedule`,
        });
        return { to: `/competition/${d.competition.id}` };
      }}
    />
  );
}
