import type { PathwayBoard, PromotionCandidate, ScoutingOverview } from "@academorix/api";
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
  SCOUTING_VISIBILITY_LABEL,
  sport,
  REGISTRY_SPORTS,
  type Id,
  type PromotionCriteria,
  type ScoutingSubject,
} from "@academorix/domain";
import {
  scoutingNoteForm,
  SCOUTING_NOTE_EMPTY,
  toScoutingNote,
  type ScoutingNoteValues,
} from "@academorix/forms/schemas";
import {
  ArrowUpRightFromSquare,
  CircleCheck,
  CircleXmark,
  Eye,
  Lock,
  Plus,
  StarFill,
} from "@gravity-ui/icons";
import { Button, Card, Chip, Switch, Table, toast } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import type { FormField, FormValues } from "../crud/types";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { PageShell } from "../layout";
import { NAV } from "../nav";
import { EmptyNote, ErrorNote, RowsSkeleton } from "../ui";
import { PickSelect } from "./kit";
import { PageTabs } from "../layout";
import { FromTo } from "../from-to";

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

function criteriaText(c: PromotionCriteria): string[] {
  const out: string[] = [];
  if (c.minAge !== undefined) out.push(`Age ${c.minAge}+`);
  if (c.minMonthsInStage !== undefined) out.push(`${c.minMonthsInStage}+ months in stage`);
  if (c.minAttendancePct !== undefined) out.push(`Attendance ${c.minAttendancePct}%+`);
  for (const t of c.tests ?? []) out.push(`${testLabel(t.testKey)} ≥ P${t.minPercentile}`);
  if (c.minOverall !== undefined) out.push(`Card overall ${c.minOverall}+`);
  if (c.coachRecommendation) out.push("Coach recommendation");
  return out;
}

export function PathwaysView() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "scouting" ? "scouting" : "pathways";
  const navigate = useNavigate();
  return (
    <PageShell
      actions={
        tab === "scouting" ? (
          <Button onPress={() => void navigate("prospects/new")}>
            <Plus aria-hidden className="size-4" />
            Add prospect
          </Button>
        ) : undefined
      }
      description="Stages from grassroots to the elite squad, promotion criteria checked against attendance, tests and the player card — and restricted scouting notes and watch lists."
      title="Pathways & scouting"
      variant="list"
    >
      <PageTabs
        ariaLabel="Pathways views"
        value={tab}
        onChange={(k) => setParams(k === "scouting" ? { tab: "scouting" } : {}, { replace: true })}
        tabs={[
          { id: "pathways", label: "Pathways" },
          {
            id: "scouting",
            label: (
              <>
                <Lock aria-hidden className="me-1 size-3.5" />
                Scouting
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
  const list = usePathways();
  const [params, setParams] = useSearchParams();
  const id = (params.get("pathway") ?? list.data?.[0]?.id ?? null) as Id<"pathway"> | null;
  const board = usePathwayBoard(id);
  if (list.isError) return <ErrorNote error={list.error} onRetry={() => void list.refetch()} />;
  if (list.isPending) return <RowsSkeleton label="Loading pathways" rows={5} />;
  return (
    <div className="space-y-5">
      <PickSelect
        label="Pathway"
        options={list.data.map((p) => ({ id: p.id, label: `${p.name}` }))}
        value={id}
        onChange={(v) => {
          const next = new URLSearchParams(params);
          next.set("pathway", v);
          setParams(next, { replace: true });
        }}
      />
      {board.isError ? (
        <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
      ) : board.isPending ? (
        <RowsSkeleton label="Loading stages" rows={6} />
      ) : (
        <Board board={board.data} />
      )}
    </div>
  );
}

function Board({ board }: { board: PathwayBoard }) {
  const p = board.pathway;
  const [onlyEligible, setOnlyEligible] = useState(false);
  const rows = board.candidates.filter((c) => !onlyEligible || c.evaluation.eligible);
  return (
    <div className="space-y-5">
      <ol
        aria-label="Stages"
        className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]"
      >
        {p.stages.map((s, i) => (
          <li key={s.key}>
            <Card className="h-full space-y-2 p-4">
              <p className="type-label text-muted">Stage {i + 1}</p>
              <p className="font-semibold">{s.label}</p>
              <p className="type-small text-muted">
                {s.teams.length ? s.teams.map((t) => t.name).join(", ") : "No team yet"} ·{" "}
                {s.athleteCount} athletes
              </p>
              {i < p.stages.length - 1 ? (
                <ul className="type-small space-y-0.5">
                  {criteriaText(s.criteria).map((c) => (
                    <li key={c}>• {c}</li>
                  ))}
                  {criteriaText(s.criteria).length === 0 ? (
                    <li className="text-muted">No criteria set</li>
                  ) : null}
                </ul>
              ) : (
                <p className="type-small text-muted">Top stage</p>
              )}
            </Card>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-heading-sm">Promotion candidates</h2>
        <Switch isSelected={onlyEligible} onChange={setOnlyEligible}>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Content>Only athletes meeting every criterion</Switch.Content>
        </Switch>
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyNote title="No candidates">
            Athletes in a stage below the top appear here.
          </EmptyNote>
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
            <ul aria-label="Criteria" className="mt-2 flex flex-wrap gap-1.5">
              {c.evaluation.checks.map((k) => (
                <li key={k.key}>
                  <Chip
                    color={k.met === true ? "success" : k.met === null ? "default" : "warning"}
                    size="sm"
                    variant="soft"
                  >
                    {k.met === true ? (
                      <CircleCheck aria-hidden className="size-3" />
                    ) : (
                      <CircleXmark aria-hidden className="size-3" />
                    )}
                    <Chip.Label>
                      {k.label}: {k.detail}
                    </Chip.Label>
                  </Chip>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {c.evaluation.eligible ? (
              <Chip color="success" size="sm" variant="soft">
                <Chip.Label>Meets criteria</Chip.Label>
              </Chip>
            ) : (
              <span className="type-small text-muted tabular-nums">
                {c.evaluation.metCount}/{c.evaluation.checks.length} met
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
                    toast.danger(e instanceof Error ? e.message : "Couldn't save"),
                  )
              }
            >
              {c.recommended ? "Recommended ✓" : "Recommend"}
            </Button>
            {c.pendingTransfer ? (
              <Chip size="sm" variant="soft">
                <Chip.Label>Transfer open</Chip.Label>
              </Chip>
            ) : (
              <Button
                isDisabled={!canPromote || noTeam}
                size="sm"
                variant="secondary"
                onPress={() => void navigate(`${pathwayId}/promote/${c.athleteId}`)}
              >
                {noTeam ? "No team in next stage" : "Promote"}
              </Button>
            )}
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

const promoteFlow = defineCreateFlow<PromoteValues, PromoteData>({
  id: "development.promote",
  resource: "pathways",
  tier: "drawer",
  module: "M11",
  title: "Promote athlete",
  description:
    "Promotion opens a team transfer; it takes effect once approved in Athletes → Transfers.",
  submitLabel: "Open transfer",
  review: false,
  draft: false,
  initialValues: (d) => ({
    toTeamId: d.candidate.toStage.teams[0]?.id ?? null,
    effectiveOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    overrideReason: "",
  }),
  steps: [
    {
      id: "promote",
      title: "Promotion",
      fields: (d) => [
        {
          kind: "select",
          name: "toTeamId",
          label: `Team in ${d.candidate.toStage.label}`,
          required: true,
          options: d.candidate.toStage.teams.map((t) => ({ id: t.id, label: t.name })),
        },
        { kind: "date", name: "effectiveOn", label: "Effective from", required: true },
        ...(d.candidate.evaluation.eligible
          ? []
          : [
              {
                kind: "textarea" as const,
                name: "overrideReason",
                label: "Why promote anyway",
                required: true,
                description: `Not met: ${d.candidate.evaluation.checks
                  .filter((c) => c.met !== true)
                  .map((c) => c.label)
                  .join(", ")}`,
              },
            ]),
      ],
    },
  ],
});

export function PromoteRoute() {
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
      onSubmit={async (v: PromoteValues) => {
        await promote.mutateAsync({
          pathwayId: pathwayId as Id<"pathway">,
          athleteId: athleteId as Id<"athlete">,
          toTeamId: v.toTeamId as Id<"team">,
          effectiveOn: v.effectiveOn!,
          overrideReason: v.overrideReason.trim() || undefined,
        });
        toast.success(`Transfer opened for ${candidate?.athleteName ?? "the athlete"}`, {
          description: "Approve it in Athletes → Transfers.",
        });
        return { to: `/development/pathways?pathway=${pathwayId}` };
      }}
    />
  );
}

// --- scouting -----------------------------------------------------------------------------------

function Scouting() {
  const q = useScoutingOverview();
  if (q.isError) return <ErrorNote error={q.error} />;
  if (q.isPending) return <RowsSkeleton label="Loading scouting" rows={6} />;
  return <ScoutingBody o={q.data} />;
}

const crmNavLive = () =>
  NAV.some(
    (e) => e.kind === "group" && e.items.some((i) => i.id === "leads" && i.status === "live"),
  );

function Stars({ value }: { value: number | null }) {
  if (value === null) return <span className="type-small text-muted">—</span>;
  return (
    <span
      aria-label={`${value} out of 5`}
      className="inline-flex items-center gap-0.5 tabular-nums"
    >
      <StarFill aria-hidden className="size-3.5 text-warning" />
      {value.toFixed(1)}
    </span>
  );
}

const subjectPath = (s: ScoutingSubject) =>
  s.kind === "athlete" ? `subjects/athlete/${s.athleteId}` : `subjects/prospect/${s.prospectId}`;

function ScoutingBody({ o }: { o: ScoutingOverview }) {
  const navigate = useNavigate();
  return (
    <div className="space-y-6">
      <p className="type-small flex items-start gap-1.5 text-muted">
        <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        Restricted: scouting is never shown to athletes or families. Each note says who can read it.
      </p>
      <section aria-label="Prospects" className="space-y-2">
        <h2 className="type-heading-sm">Prospects</h2>
        <Table>
          <Table.ScrollContainer>
            <Table.Content aria-label="Prospects" className="min-w-[760px]">
              <Table.Header>
                <Table.Column isRowHeader>Player</Table.Column>
                <Table.Column>Club</Table.Column>
                <Table.Column>Potential</Table.Column>
                <Table.Column>Watch lists</Table.Column>
                <Table.Column>Trial</Table.Column>
                <Table.Column>
                  <span className="sr-only">Actions</span>
                </Table.Column>
              </Table.Header>
              <Table.Body>
                {o.prospects.map((p) => (
                  <Table.Row key={p.id} id={p.id}>
                    <Table.Cell>
                      <Link
                        className="font-semibold hover:underline"
                        to={subjectPath({ kind: "prospect", prospectId: p.id })}
                      >
                        {p.firstName} {p.lastName}
                      </Link>
                      <span className="type-small block text-muted">
                        {sport(p.sportKey).name}
                        {p.position ? ` · ${p.position}` : ""}
                        {p.age !== null ? ` · ${p.age}` : ""} · {p.notes} note
                        {p.notes === 1 ? "" : "s"}
                      </span>
                    </Table.Cell>
                    <Table.Cell>{p.currentClub ?? "—"}</Table.Cell>
                    <Table.Cell>
                      <Stars value={p.avgRating} />
                    </Table.Cell>
                    <Table.Cell>{p.watchLists.join(", ") || "—"}</Table.Cell>
                    <Table.Cell>
                      {p.invite ? (
                        <span className="flex flex-col items-start gap-1">
                          <span className="type-small">
                            Invited{p.invite.trialOn ? ` · ${formatDate(p.invite.trialOn)}` : ""}
                          </span>
                          {p.invite.leadHref ? (
                            <Link
                              className="type-small inline-flex items-center gap-1 text-accent hover:underline"
                              to={p.invite.leadHref}
                            >
                              CRM lead
                              <ArrowUpRightFromSquare
                                aria-hidden
                                className="size-3 rtl:-scale-x-100"
                              />
                            </Link>
                          ) : null}
                        </span>
                      ) : (
                        <span className="type-small text-muted">Not invited</span>
                      )}
                    </Table.Cell>
                    <Table.Cell>
                      <span className="flex justify-end gap-1">
                        <Button
                          isDisabled={!o.can.write}
                          size="sm"
                          variant="ghost"
                          onPress={() => void navigate(`notes/new?prospect=${p.id}`)}
                        >
                          Add note
                        </Button>
                        <Button
                          isDisabled={!o.can.invite}
                          size="sm"
                          variant="ghost"
                          onPress={() => void navigate(`prospects/${p.id}/invite`)}
                        >
                          {p.invite ? "Re-invite" : "Invite to trial"}
                        </Button>
                      </span>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
        {!o.crm || !crmNavLive() ? (
          <p className="type-small text-muted">
            Trial invites are recorded here; CRM leads are created once Enrollment & CRM is live.
          </p>
        ) : null}
      </section>

      <section aria-label="Watch lists" className="space-y-2">
        <h2 className="type-heading-sm">Watch lists</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {o.watchLists.map((w) => (
            <WatchListCard key={w.id} canWrite={o.can.write} w={w} />
          ))}
          {o.watchLists.length === 0 ? <EmptyNote title="No watch lists you can see" /> : null}
        </div>
      </section>

      <section aria-label="Recent notes" className="space-y-2">
        <h2 className="type-heading-sm">Recent notes</h2>
        <ul className="space-y-2">
          {o.recentNotes.map((n) => (
            <li key={n.id}>
              <Card className="space-y-1 p-4">
                <p className="flex flex-wrap items-center gap-2 text-sm">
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
                    <Chip.Label>{SCOUTING_VISIBILITY_LABEL[n.visibility]}</Chip.Label>
                  </Chip>
                </p>
                <p className="max-w-prose text-sm">{n.body}</p>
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
  const set = useSetWatchListEntry();
  return (
    <Card className="space-y-2 p-4">
      <p className="flex items-center gap-2 font-semibold">
        {w.name}
        <Chip size="sm" variant="soft">
          <Chip.Label>{w.visibility === "private" ? "Private" : "Shared with coaches"}</Chip.Label>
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
            className="flex items-center gap-2 py-1.5 text-sm"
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
                aria-label={`Remove ${e.subject.name} from ${w.name}`}
                size="sm"
                variant="ghost"
                onPress={() =>
                  void set
                    .mutateAsync({ watchListId: w.id, subject: e.subject.subject, on: false })
                    .catch((err: unknown) =>
                      toast.danger(err instanceof Error ? err.message : "Couldn't save"),
                    )
                }
              >
                Remove
              </Button>
            ) : null}
          </li>
        ))}
        {w.entries.length === 0 ? <li className="type-small py-1.5 text-muted">Empty</li> : null}
      </ul>
    </Card>
  );
}

// --- one player's notes (drawer) ------------------------------------------------------------------

export function ScoutingSubjectRoute() {
  const { kind, id } = useParams();
  const navigate = useNavigate();
  const subject: ScoutingSubject | null =
    kind === "athlete"
      ? { kind: "athlete", athleteId: id as Id<"athlete"> }
      : kind === "prospect"
        ? { kind: "prospect", prospectId: id as Id<"prospect"> }
        : null;
  const q = useScoutingNotes(subject);
  const name = q.data?.[0]?.subject.name ?? "Scouting notes";
  return (
    <RouteDrawer ariaLabel="Scouting notes" size="lg">
      <ResourceDrawer
        cancelLabel="Close"
        primary={{
          label: "Add note",
          access: { resource: "scouting", action: "create" },
          onPress: () =>
            void navigate(
              `/development/pathways/notes/new?${kind === "athlete" ? "athlete" : "prospect"}=${id}`,
            ),
        }}
        subtitle={q.data?.[0]?.subject.detail}
        title={name}
      >
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isPending ? (
          <RowsSkeleton label="Loading notes" rows={4} />
        ) : q.data.length === 0 ? (
          <EmptyNote title="No notes you can read" />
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
                    <Chip.Label>{SCOUTING_VISIBILITY_LABEL[n.visibility]}</Chip.Label>
                  </Chip>
                  {n.context ? <span className="type-small text-muted">{n.context}</span> : null}
                </p>
                <p className={clsx("max-w-prose text-sm whitespace-pre-line")}>{n.body}</p>
                {n.tags.length ? (
                  <p className="type-small text-muted">{n.tags.join(", ")}</p>
                ) : null}
              </DrawerSection>
            ))}
          </div>
        )}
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

const noteFlow = defineCreateFlow<NoteValues, NoteData>({
  id: "development.scouting-note",
  resource: "scouting",
  tier: "drawer",
  module: "M11",
  title: "Add scouting note",
  description: "Restricted — never visible to athletes or families.",
  submitLabel: "Save note",
  review: false,
  draft: false,
  initialValues: (d) => ({ ...SCOUTING_NOTE_EMPTY, subject: d.preset }),
  steps: [
    {
      id: "note",
      title: "Note",
      fields: (d) => [
        { kind: "select", name: "subject", label: "Player", required: true, options: d.subjects },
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
});

export function ScoutingNoteRoute() {
  const o = useScoutingOverview();
  const add = useAddScoutingNote();
  const [params] = useSearchParams();
  const data = useMemo((): NoteData | undefined => {
    if (!o.data) return undefined;
    const subjects = [
      ...o.data.prospects.map((p) => ({
        id: `prospect:${p.id}`,
        label: `${p.firstName} ${p.lastName} · ${p.currentClub ?? "prospect"}`,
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
      subjects.push({ id: preset!, label: "This athlete" });
    return {
      subjects: [...new Map(subjects.map((s) => [s.id, s])).values()],
      isPanel: o.data.can.panel,
      preset,
    };
  }, [o.data, params]);
  return (
    <CreateFlow
      data={data}
      flow={noteFlow}
      onSubmit={async (v: NoteValues) => {
        const [kind, id] = (v.subject ?? "").split(":");
        const subject: ScoutingSubject =
          kind === "athlete"
            ? { kind: "athlete", athleteId: id as Id<"athlete"> }
            : { kind: "prospect", prospectId: id as Id<"prospect"> };
        await add.mutateAsync({ subject, ...toScoutingNote(v) });
        toast.success("Note saved");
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

const prospectFlow = defineCreateFlow<ProspectValues, { thisYear: number }>({
  id: "development.prospect",
  resource: "scouting",
  tier: "drawer",
  module: "M11",
  title: "Add prospect",
  description: "An external player you're watching. Year of birth only — no full date of birth.",
  submitLabel: "Save prospect",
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
      title: "Prospect",
      fields: (d) => [
        { kind: "text", name: "firstName", label: "First name", required: true },
        { kind: "text", name: "lastName", label: "Last name", required: true },
        {
          kind: "text",
          name: "birthYear",
          label: "Year of birth",
          placeholder: String(d.thisYear - 10),
          validate: (v) =>
            typeof v === "string" &&
            v &&
            (!/^\d{4}$/.test(v) || Number(v) > d.thisYear - 3 || Number(v) < d.thisYear - 30)
              ? "Enter a year like 2016"
              : null,
        },
        {
          kind: "select",
          name: "sportKey",
          label: "Sport",
          required: true,
          options: REGISTRY_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
        },
        { kind: "text", name: "currentClub", label: "Current club" },
        { kind: "text", name: "position", label: "Position / stroke" },
        {
          kind: "text",
          name: "contactName",
          label: "Parent / guardian name",
          description: "Needed for a trial invite.",
        },
        { kind: "email", name: "contactEmail", label: "Parent / guardian email" },
      ],
    },
  ],
});

export function ProspectCreateRoute() {
  const save = useSaveProspect();
  const data = useMemo(() => ({ thisYear: new Date().getFullYear() }), []);
  return (
    <CreateFlow
      data={data}
      flow={prospectFlow}
      onSubmit={async (v: ProspectValues) => {
        const p = await save.mutateAsync({
          firstName: v.firstName,
          lastName: v.lastName,
          birthYear: v.birthYear ? Number(v.birthYear) : null,
          sportKey: (v.sportKey ?? "football") as never,
          currentClub: v.currentClub || null,
          position: v.position || null,
          contactName: v.contactName || null,
          contactEmail: v.contactEmail || null,
        });
        toast.success(`${p.firstName} ${p.lastName} added`);
        return { to: "/development/pathways?tab=scouting" };
      }}
    />
  );
}

type InviteValues = { trialOn: string | null };

const inviteFlow = defineCreateFlow<
  InviteValues,
  { name: string; contact: string | null; today: string }
>({
  id: "development.trial-invite",
  resource: "scouting",
  tier: "drawer",
  module: "M11",
  title: "Invite to a trial",
  description:
    "Records the invite and, where Enrollment & CRM is available, creates a lead for the front desk.",
  submitLabel: "Send invite",
  review: false,
  draft: false,
  initialValues: () => ({ trialOn: null }),
  steps: [
    {
      id: "invite",
      title: "Trial",
      fields: (d) => [
        {
          kind: "date",
          name: "trialOn",
          label: "Trial date",
          description: d.contact
            ? `Invite goes to ${d.contact}.`
            : "Add a parent / guardian email to the prospect first.",
          validate: (v) => (typeof v === "string" && v < d.today ? "Pick a future date" : null),
        },
      ],
    },
  ],
});

export function TrialInviteRoute() {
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
            today: new Date().toISOString().slice(0, 10),
          }
        : undefined,
    [p],
  );
  return (
    <CreateFlow
      data={data}
      flow={inviteFlow}
      subtitle={data?.name}
      onSubmit={async (v: InviteValues) => {
        const out = await invite.mutateAsync({
          prospectId: prospectId as Id<"prospect">,
          trialOn: v.trialOn,
        });
        toast.success(`${out.firstName} invited`, {
          description: out.invite?.leadHref
            ? "A CRM lead was created for the follow-up."
            : undefined,
        });
        return { to: "/development/pathways?tab=scouting" };
      }}
    />
  );
}
