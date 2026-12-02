import { EmptyState } from "@/components/platform/empty-state";
import { Notice } from "@/components/platform";
import {
  trialStage,
  type TrialBoard,
  type TrialBookingView,
  type TrialDecision,
  type TrialSlotId,
  type TrialSlotView,
} from "@academorix/api";
import {
  useConvertTrialCandidate,
  useCreateTrialSlot,
  useDecideTrialCandidate,
  useInviteTrialCandidate,
  useRecordTrialAttendance,
  useTrialBoard,
  useAdminWaitlist,
} from "@academorix/api/react";
import { sport, type Gender, type Id } from "@academorix/domain";
import {
  Ban,
  Calendar,
  ChevronDown,
  CircleCheck,
  CircleXmark,
  Flag,
  type CircleInfo,
} from "@gravity-ui/icons";
import {
  Button,
  Card,
  Description,
  Dropdown,
  Label,
  SearchField,
  TextArea,
  TextField,
} from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { useIsTeamScoped } from "@/functions/access.function";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { FillMeter } from "@/components/platform/fill-meter";

import { useCareCan } from "../care/kit";
import { errorMessage, ResourcePageHeader } from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { ALL } from "../filters";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatShortDate, formatTimeRange } from "../format";
import { useUrlView, ViewSegment } from "../layout";
import { TeamTag } from "../programme";
import { ToneChip, type ChipTone } from "../tone-chip";
import { DetailSkeleton, ErrorNote, RowsSkeleton } from "../ui";
import { useTrialLabels } from "./labels";
import { TrialStageBoard } from "./trial-board";
import { STAGE_STYLE, TrialList } from "./trial-list";
import { trialAccess } from "./trial-list-model";
import { defaultTeam, nextSlotFor, placesTaken } from "./trials-model";
import { fieldHelp } from "../help/registry";
import { useEnrollmentLabels } from "../enrollment/kit";
import { useAllOfLevel } from "@academorix/tenancy";
import { TrialistVideoSection, TrialVideoConsentSection, TrialVideoLink } from "./trial-video";

// Trial chips: tone + icon + word, never colour alone (S7).
type ChipStyle = { tone: ChipTone; icon: typeof CircleInfo };
const BOOKING_STYLE: Record<TrialBookingView["status"], ChipStyle> = {
  booked: { tone: "default", icon: Calendar },
  attended: { tone: "success", icon: CircleCheck },
  no_show: { tone: "warning", icon: CircleXmark },
  cancelled: { tone: "default", icon: Ban },
};

/*
 * /teams/trials — the trial board (canvas): invite → attend → outcome (offer / waitlist /
 * decline) → convert. Board = candidates by stage on HeroUI Pro Kanban, cards dragged between
 * stages (./trial-board — attendance and outcome writes, the decline reason, role rules);
 * Sessions = each team's trial sessions with
 * places. A candidate opens in a drawer (/teams/trials/:candidateId): attendance, the outcome
 * and "Convert to registration", which files a request in Enrollment › Registrations (the
 * existing flow creates the athlete, membership and first invoice on acceptance).
 * Invite (/teams/trials/invite) and New trial session (/teams/trials/sessions/new) are
 * CreateFlow drawers for the workspace. A coach sees his own teams' trials without guardian
 * contact details, marks attendance and records the outcome.
 */

type Translate = ReturnType<typeof useT>;

const decisions = (t: Translate): readonly { id: TrialDecision; label: string }[] => [
  { id: "offer", label: t("console.enrollment.trials.decision.offer") },
  { id: "waitlist", label: t("console.enrollment.trials.decision.waitlist") },
  { id: "decline", label: t("console.enrollment.trials.decision.decline") },
];
const when = (s: { startsAt: string; endsAt?: string }) =>
  `${formatShortDate(s.startsAt)}${s.endsAt ? ` · ${formatTimeRange(s.startsAt, s.endsAt)}` : ""}`;

export function TrialsView() {
  const navigate = useNavigate();
  const teamScoped = useIsTeamScoped();
  const q = useTrialBoard();
  const board = q.data;
  const [view, setView] = useUrlView<"board" | "list" | "sessions">(
    "view",
    ["board", "list", "sessions"],
    "board",
  );
  // Places and the next trial session are per team (TrialsBoard): the board opens on the team
  // with the soonest trial session; "All teams" stays one choice away.
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState("");
  const t = useT();
  const allOf = useAllOfLevel();
  const team = picked ?? (board ? (defaultTeam(board.teams, board.slots) ?? ALL) : ALL);

  const candidates = useMemo(
    () =>
      (board?.candidates ?? []).filter(
        (c) =>
          (team === ALL || c.teamId === team) &&
          (!text.trim() ||
            `${c.child.firstName} ${c.child.lastName} ${c.teamName} ${c.guardian?.name ?? ""}`
              .toLowerCase()
              .includes(text.trim().toLowerCase())),
      ),
    [board, team, text],
  );
  const slots = (board?.slots ?? []).filter((s) => team === ALL || s.teamId === team);
  const chosenTeam = board?.teams.find((x) => x.id === team) ?? null;
  const leadBookings = (board?.leadBookings ?? []).filter(
    (b) => team === ALL || b.session.teamName === chosenTeam?.name,
  );
  const upcoming = slots.filter((s) => !s.past).length;

  return (
    <div className="space-y-4">
      <ResourcePageHeader
        description={
          board
            ? `${t("console.enrollment.trials.subLine")} ${t("console.enrollment.trials.upcomingCount", { count: upcoming })}${teamScoped ? ` · ${t("console.enrollment.trials.yourTeams")}` : ""}.`
            : t("console.enrollment.trials.subLine")
        }
        primary={
          board?.can.invite
            ? {
                label: t("console.enrollment.trials.invite"),
                onPress: () => void navigate("invite"),
              }
            : undefined
        }
        secondary={
          board?.can.schedule ? (
            <Button variant="secondary" onPress={() => void navigate("sessions/new")}>
              <Calendar aria-hidden className="size-4" />
              {t("console.enrollment.trials.newSession")}
            </Button>
          ) : undefined
        }
        title={t("console.enrollment.trials.title")}
      />
      {board ? <AccessNote access={trialAccess(board.can, teamScoped)} /> : null}
      {/* One toolbar line: search, the team, and Board / List / Sessions. */}
      <div className="flex flex-wrap items-center gap-2" role="search">
        <SearchField
          aria-label={t("console.enrollment.trials.search")}
          className="w-full sm:w-72"
          value={text}
          onChange={setText}
        >
          <SearchField.Group className="md:h-8">
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t("console.enrollment.trials.searchPlaceholder")} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        {board && board.teams.length > 0 ? (
          <TeamChip
            allLabel={allOf("team", t("console.enrollment.trials.allTeams"))}
            label={t("console.enrollment.trials.team")}
            teams={board.teams}
            value={team}
            onChange={setPicked}
          />
        ) : null}
        <div className="ms-auto">
          <ViewSegment
            ariaLabel={t("console.enrollment.trials.view")}
            options={[
              { id: "board", label: t("console.enrollment.trials.viewBoard") },
              { id: "list", label: t("console.enrollment.trials.viewList") },
              { id: "sessions", label: t("console.enrollment.trials.viewSessions") },
            ]}
            value={view}
            onChange={setView}
          />
        </div>
      </div>
      {board && chosenTeam ? (
        <TeamBand
          board={board}
          team={chosenTeam}
          onInvite={(s) => void navigate(`invite?slot=${s.id}`)}
        />
      ) : null}
      {!board ? (
        q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <RowsSkeleton label={t("console.enrollment.trials.loading")} />
        )
      ) : view === "list" ? (
        <TrialList
          board={board}
          candidates={candidates}
          teamScoped={teamScoped}
          onOpen={(c) => void navigate(c.id)}
        />
      ) : view === "board" ? (
        candidates.length ? (
          <TrialStageBoard
            board={board}
            candidates={candidates}
            teamScoped={teamScoped}
            onOpen={(c) => void navigate(c.id)}
          />
        ) : (
          <EmptyState
            illustration="onboarding"
            title={t("console.enrollment.trials.empty")}
            why={
              board.can.invite
                ? t("console.enrollment.trials.emptyInvite")
                : t("console.enrollment.trials.emptyCoach")
            }
          />
        )
      ) : (
        <Sessions
          board={board}
          leadBookings={leadBookings}
          slots={slots}
          onInvite={(s) => void navigate(`invite?slot=${s.id}`)}
        />
      )}
    </div>
  );
}

/** The team as a chip with a menu ("Team: U12 Girls"): every team the caller runs trials for. */
function TeamChip({
  label,
  allLabel,
  teams,
  value,
  onChange,
}: {
  label: string;
  allLabel: string;
  teams: TrialBoard["teams"];
  value: string;
  onChange: (value: string) => void;
}) {
  const current = teams.find((x) => x.id === value)?.name;
  const text = current ? `${label}: ${current}` : allLabel;
  return (
    <Dropdown>
      <Button
        aria-label={text}
        className={clsx(
          "h-8 shrink-0 gap-1.5 rounded-full border px-3 type-small max-md:h-11",
          current ? "border-accent bg-accent-soft font-semibold" : "border-border bg-surface",
        )}
        size="sm"
        variant="secondary"
      >
        <span className="max-w-56 truncate">{text}</span>
        <ChevronDown aria-hidden className="size-3.5" />
      </Button>
      <Dropdown.Popover className="max-h-80 min-w-[220px]" placement="bottom start">
        <Dropdown.Menu
          aria-label={label}
          disallowEmptySelection
          selectedKeys={new Set([value])}
          selectionMode="single"
          onAction={(key) => onChange(String(key))}
        >
          {[{ id: ALL, name: allLabel, branchName: "" }, ...teams].map((o) => (
            <Dropdown.Item key={o.id} id={o.id} textValue={o.name}>
              <Label>{o.name}</Label>
              {o.branchName ? <Description>{o.branchName}</Description> : null}
              <Dropdown.ItemIndicator />
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/**
 * The chosen team in one band (TrialsBoard): the team and where it trains; its places (for who
 * may read the waitlist); and its next trial session with Invite to this session and the video.
 */
function TeamBand({
  board,
  team,
  onInvite,
}: {
  board: TrialBoard;
  team: TrialBoard["teams"][number];
  onInvite: (s: TrialSlotView) => void;
}) {
  const t = useT();
  const canReadPlaces = useCareCan("waitlist.manage");
  const next = nextSlotFor(board.slots, team.id);
  return (
    <Card
      aria-label={t("console.enrollment.trials.band.label", { team: team.name })}
      className="grid gap-0 p-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1.2fr)]"
      role="region"
    >
      <div className="min-w-0 space-y-1.5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <TeamTag name={team.name} sportKey={team.sportKey} />
          <span className="type-small text-muted">{sport(team.sportKey).name}</span>
        </div>
        <p className="type-small text-muted">{team.branchName}</p>
      </div>
      <div className="min-w-0 border-t border-separator p-4 md:border-s md:border-t-0">
        {canReadPlaces ? (
          <TeamPlacesCell teamId={team.id} teamName={team.name} />
        ) : (
          <p className="type-small text-muted">
            {t("console.enrollment.trials.band.placesHidden")}
          </p>
        )}
      </div>
      <div className="min-w-0 space-y-2 border-t border-separator p-4 md:border-s md:border-t-0">
        {next ? (
          <>
            <p className="type-small font-semibold tabular-nums">{when(next)}</p>
            <p className="type-small text-muted [overflow-wrap:anywhere]">
              {next.venue} ·{" "}
              {t("console.enrollment.trials.invitedOf", {
                invited: next.invited,
                capacity: next.capacity,
              })}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {board.can.invite && next.invited < next.capacity ? (
                <Button size="sm" variant="secondary" onPress={() => onInvite(next)}>
                  {t("console.enrollment.trials.inviteToSession")}
                </Button>
              ) : null}
              <TrialVideoLink slotId={next.id} />
            </div>
          </>
        ) : (
          <p className="type-small text-muted">{t("console.enrollment.trials.band.noSession")}</p>
        )}
      </div>
    </Card>
  );
}

/** "Places left": the team's places from the waitlist read (capacity, enrolled, held, waiting). */
function TeamPlacesCell({ teamId, teamName }: { teamId: string; teamName: string }) {
  const t = useT();
  const q = useAdminWaitlist();
  const places = q.data?.teams.find((x) => x.team.id === teamId);
  if (!places)
    return <p className="type-small text-muted">{t("console.enrollment.trials.band.places")}</p>;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="type-small font-semibold">
          {t("console.enrollment.trials.band.places")}
        </span>
        <span className="type-small font-semibold tabular-nums">
          {t("console.enrollment.trials.band.left", { count: places.free })}
        </span>
      </div>
      <FillMeter
        label={t("console.enrollment.trials.band.meter", { team: teamName })}
        max={places.capacity}
        value={placesTaken(places)}
        valueText={t("console.enrollment.trials.band.left", { count: places.free })}
      />
      <p className="type-small text-muted tabular-nums">
        {t("console.enrollment.trials.band.placesLine", {
          capacity: places.capacity,
          enrolled: places.enrolled,
          held: places.openOffers,
          waiting: places.waiting,
        })}
      </p>
    </div>
  );
}

/** How this role meets trials, from the flags the server returned; nothing is guessed here. */
function AccessNote({ access }: { access: "frontDesk" | "coach" | "viewOnly" }) {
  const t = useT();
  if (access === "frontDesk") return null;
  return (
    <Notice kind="info">
      {access === "coach"
        ? t("console.enrollment.trials.access.coach")
        : t("console.enrollment.trials.access.viewOnly")}
    </Notice>
  );
}

function Sessions({
  board,
  slots,
  leadBookings,
  onInvite,
}: {
  board: TrialBoard;
  slots: readonly TrialSlotView[];
  leadBookings: readonly TrialBookingView[];
  onInvite: (s: TrialSlotView) => void;
}) {
  const t = useT();
  if (!slots.length && !leadBookings.length)
    return (
      <EmptyState
        illustration="empty-schedule"
        title={t("console.enrollment.trials.noSessions")}
        why={
          board.can.schedule
            ? t("console.enrollment.trials.noSessionsSchedule")
            : t("console.enrollment.trials.noSessionsCoach")
        }
      />
    );
  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <ul className="grid grid-cols-1 gap-3 pb-4 md:grid-cols-2 xl:grid-cols-3">
        {slots.map((s) => {
          const full = s.invited >= s.capacity;
          return (
            <li
              key={s.id}
              className="flex min-w-0 flex-col gap-3 rounded-surface border border-separator bg-surface p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{s.teamName}</p>
                  <p className="type-small text-muted">
                    {sport(s.sportKey).name} · {s.branchName}
                  </p>
                </div>
                {s.past ? (
                  <ToneChip
                    icon={Flag}
                    label={t("console.enrollment.trials.done")}
                    tone="default"
                  />
                ) : full ? (
                  <ToneChip icon={Ban} label={t("console.enrollment.trials.full")} tone="warning" />
                ) : (
                  <ToneChip
                    icon={CircleCheck}
                    label={t("console.enrollment.trials.open")}
                    tone="success"
                  />
                )}
              </div>
              <p className="type-small tabular-nums">{when(s)}</p>
              <p className="type-small text-muted [overflow-wrap:anywhere]">{s.venue}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="type-small tabular-nums">
                  {t("console.enrollment.trials.invitedOf", {
                    invited: s.invited,
                    capacity: s.capacity,
                  })}
                  {s.past ? ` · ${t("console.enrollment.trials.came", { count: s.attended })}` : ""}
                </span>
                <TrialVideoLink slotId={s.id} />
                {board.can.invite && !s.past && !full ? (
                  <Button
                    className="min-h-11 sm:min-h-9"
                    size="sm"
                    variant="secondary"
                    onPress={() => onInvite(s)}
                  >
                    {t("console.enrollment.trials.inviteToSession")}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <LeadBookings bookings={leadBookings} />
    </div>
  );
}

/** Enrollment's lead-linked trial bookings — the same rows Leads shows; run from the lead. */
function LeadBookings({ bookings }: { bookings: readonly TrialBookingView[] }) {
  const t = useT();
  const labels = useEnrollmentLabels();
  if (!bookings.length) return null;
  return (
    <section aria-labelledby="trials-from-leads" className="flex flex-col gap-2 pb-4">
      <div>
        <h2 className="font-semibold" id="trials-from-leads">
          {t("console.enrollment.trials.fromLeads")}
        </h2>
        <p className="type-small text-muted">{t("console.enrollment.trials.fromLeadsHint")}</p>
      </div>
      <ul className="divide-y divide-separator rounded-surface border border-separator bg-surface">
        {bookings.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
            <div className="min-w-0">
              <p className="truncate font-medium">{b.childName}</p>
              <p className="type-small text-muted tabular-nums">
                {[b.session.teamName ?? b.session.title, formatShortDate(b.session.startsAt)]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <ToneChip {...BOOKING_STYLE[b.status]} label={labels.trialStatus(b.status)} />
              {b.leadId ? (
                <Link
                  className="type-small font-medium text-accent underline-offset-2 hover:underline"
                  to={`/enrollment/leads/${b.leadId}`}
                >
                  {t("console.enrollment.trials.openLead")}
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// --- candidate drawer ---------------------------------------------------------------------------

export function TrialCandidateRoute() {
  const { candidateId } = useParams();
  const t = useT();
  const labels = useTrialLabels();
  const DECISIONS = decisions(t);
  const teamScoped = useIsTeamScoped();
  const q = useTrialBoard();
  const attend = useRecordTrialAttendance();
  const decide = useDecideTrialCandidate();
  const convert = useConvertTrialCandidate();
  const c = q.data?.candidates.find((x) => x.id === candidateId);
  const [decision, setDecision] = useState<TrialDecision | null>(null);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      notify.success(done);
      return true;
    } catch (e) {
      notify.danger(t("console.enrollment.trials.couldntSave"), { description: errorMessage(e) });
      return false;
    }
  };
  const saveDecision = async () => {
    setTried(true);
    if (!c || !decision || (decision === "decline" && !note.trim())) return;
    if (
      await act(
        () => decide.mutateAsync({ candidateId: c.id, decision, note: note.trim() || null }),
        t("console.enrollment.trials.outcomeSaved", {
          stage: DECISIONS.find((d) => d.id === decision)!.label,
        }),
      )
    ) {
      setDecision(null);
      setNote("");
      setTried(false);
    }
  };

  return (
    <RouteDrawer
      kind="trialist"
      ariaLabel={
        c ? `${c.child.firstName} ${c.child.lastName}` : t("console.enrollment.trials.trialist")
      }
      size="md"
    >
      {q.isError ? (
        <ResourceDrawer hideCancel title={t("console.enrollment.trials.trialist")}>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : !c ? (
        <ResourceDrawer
          hideCancel
          title={
            q.isPending
              ? t("console.enrollment.trials.trialist")
              : t("console.enrollment.trials.notFound")
          }
        >
          {q.isPending ? (
            <DetailSkeleton label={t("console.enrollment.trials.loadingTrialist")} rows={4} />
          ) : null}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel={t("console.enrollment.trials.close")}
          meta={<ToneChip {...STAGE_STYLE[trialStage(c)]} label={labels.stage(trialStage(c))} />}
          primary={
            c.can.convert
              ? {
                  label: t("console.enrollment.trials.convert"),
                  isPending: convert.isPending,
                  onPress: () =>
                    void act(
                      () => convert.mutateAsync({ candidateId: c.id }),
                      t("console.enrollment.trials.registrationFiled"),
                    ),
                }
              : undefined
          }
          subtitle={`${t("console.enrollment.trials.teamTrial", { team: c.teamName })} · ${when(c)}`}
          title={`${c.child.firstName} ${c.child.lastName}`}
        >
          <div className="space-y-6">
            <DrawerFacts
              items={[
                {
                  label: t("console.enrollment.trials.age"),
                  value: t("console.enrollment.trials.ageValue", {
                    age: c.child.age,
                    date: formatShortDate(c.child.dateOfBirth),
                  }),
                },
                { label: t("console.enrollment.trials.source"), value: c.source ?? "—" },
                {
                  label: t("console.enrollment.trials.guardian"),
                  wide: true,
                  value: c.guardian ? (
                    <>
                      {c.guardian.name}
                      <span className="type-small block text-muted">
                        {[c.guardian.email, c.guardian.phone].filter(Boolean).join(" · ")}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted">
                      {t("console.enrollment.trials.contactAtDesk")}
                    </span>
                  ),
                },
                ...(c.note
                  ? [{ label: t("console.enrollment.trials.note"), value: c.note, wide: true }]
                  : []),
              ]}
            />
            <DrawerSection title={t("console.enrollment.trials.attendance")}>
              {c.can.attend ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    className="min-h-11 sm:min-h-9"
                    isDisabled={c.status === "attended"}
                    isPending={attend.isPending}
                    variant={c.status === "attended" ? "primary" : "secondary"}
                    onPress={() =>
                      void act(
                        () => attend.mutateAsync({ candidateId: c.id, attended: true }),
                        t("console.enrollment.trials.markedAttended"),
                      )
                    }
                  >
                    {t("console.enrollment.trials.attended")}
                  </Button>
                  <Button
                    className="min-h-11 sm:min-h-9"
                    isDisabled={c.status === "no_show"}
                    isPending={attend.isPending}
                    variant={c.status === "no_show" ? "danger" : "tertiary"}
                    onPress={() =>
                      void act(
                        () => attend.mutateAsync({ candidateId: c.id, attended: false }),
                        t("console.enrollment.trials.markedNoShow"),
                      )
                    }
                  >
                    {t("console.enrollment.trials.noShow")}
                  </Button>
                </div>
              ) : (
                <p className="type-small text-muted">
                  {c.status === "attended"
                    ? t("console.enrollment.trials.attendedDot")
                    : c.status === "no_show"
                      ? t("console.enrollment.trials.didntCome")
                      : t("console.enrollment.trials.blocked.notStarted")}
                </p>
              )}
            </DrawerSection>
            <DrawerSection title={t("console.enrollment.trials.outcome")}>
              {c.can.decide ? (
                // Reports a drafted outcome / note to the drawer, so closing or navigating
                // away asks "Discard unsaved changes?" first.
                <RouteOverlayForm
                  className="space-y-3"
                  id="trial-outcome"
                  isDirty={(decision !== null && decision !== c.decision) || note.trim() !== ""}
                  onSubmit={() => void saveDecision()}
                >
                  <div
                    aria-label={t("console.enrollment.trials.outcome")}
                    className="flex flex-wrap gap-2"
                    role="group"
                  >
                    {DECISIONS.map((d) => (
                      <Button
                        key={d.id}
                        aria-pressed={(decision ?? c.decision) === d.id}
                        className="min-h-11 sm:min-h-9"
                        variant={(decision ?? c.decision) === d.id ? "primary" : "secondary"}
                        onPress={() => setDecision(d.id)}
                      >
                        {d.label}
                      </Button>
                    ))}
                  </div>
                  {decision ? (
                    <>
                      <TextField
                        isInvalid={tried && decision === "decline" && !note.trim()}
                        isRequired={decision === "decline"}
                        value={note}
                        onChange={setNote}
                      >
                        <Label>
                          {decision === "decline"
                            ? t("console.enrollment.trials.reasonForFamily")
                            : t("console.enrollment.trials.noteOptional")}
                        </Label>
                        <TextArea maxLength={500} rows={3} />
                      </TextField>
                      <Button
                        className="min-h-11 sm:min-h-9"
                        isPending={decide.isPending}
                        onPress={() => void saveDecision()}
                      >
                        {t("console.enrollment.trials.saveOutcome")}
                      </Button>
                    </>
                  ) : null}
                </RouteOverlayForm>
              ) : (
                <p className="type-small text-muted">
                  {c.decision
                    ? `${DECISIONS.find((d) => d.id === c.decision)!.label}${c.registrationId ? t("console.enrollment.trials.requestFiledSuffix") : "."}`
                    : t("console.enrollment.trials.outcomeFollows")}
                </p>
              )}
            </DrawerSection>
            <TrialVideoConsentSection c={c} />
            <TrialistVideoSection candidateId={c.id} />
            {c.registrationId ? (
              <DrawerSection title={t("console.enrollment.trials.registration")}>
                {teamScoped ? (
                  <p className="type-small text-muted">
                    {t("console.enrollment.trials.deskProcessing")}
                  </p>
                ) : (
                  <Link
                    className="type-small font-medium text-link"
                    to={`/enrollment/registrations/${c.registrationId}`}
                  >
                    {t("console.enrollment.trials.openRequest")}
                  </Link>
                )}
              </DrawerSection>
            ) : c.decision === "offer" && !teamScoped ? (
              <p className="type-small text-muted">
                {t("console.enrollment.trials.convertHint", { team: c.teamName })}
              </p>
            ) : null}
          </div>
        </ResourceDrawer>
      )}
    </RouteDrawer>
  );
}

// --- invite -------------------------------------------------------------------------------------

interface InviteValues extends Record<string, unknown> {
  slotId: string | null;
  childFirstName: string;
  childLastName: string;
  dateOfBirth: string;
  gender: Gender | null;
  guardianFirstName: string;
  guardianLastName: string;
  email: string;
  phone: string;
  source: string;
  idempotencyKey: string;
}

/** How they heard: the stored value stays the English id; only the label is translated. */
const HEARD_FROM = [
  { id: "Website", key: "website" },
  { id: "Referral", key: "referral" },
  { id: "Open day", key: "openDay" },
  { id: "Social", key: "social" },
  { id: "Walk-in", key: "walkIn" },
] as const;

const inviteFlow = (t: Translate) =>
  defineCreateFlow<InviteValues, { board: TrialBoard; slotId: string | null }>({
    id: "trials.invite",
    resource: "leads",
    tier: "drawer",
    module: "M3",
    title: t("console.enrollment.trials.inviteTitle"),
    description: t("console.enrollment.trials.inviteDescription"),
    submitLabel: t("console.enrollment.trials.sendInvitation"),
    review: true,
    draft: false,
    initialValues: (d) => ({
      slotId: d.slotId,
      childFirstName: "",
      childLastName: "",
      dateOfBirth: "",
      gender: null,
      guardianFirstName: "",
      guardianLastName: "",
      email: "",
      phone: "",
      source: "",
      idempotencyKey: crypto.randomUUID(),
    }),
    steps: [
      {
        id: "session",
        title: t("console.enrollment.trials.stepSession"),
        fields: (d) => [
          {
            name: "slotId",
            label: t("console.enrollment.trials.trialSession"),
            kind: "select",
            required: true,
            options: d.board.slots
              .filter((s) => !s.past && s.invited < s.capacity)
              .map((s) => ({ id: s.id, label: `${s.teamName} · ${when(s)}` })),
          },
          {
            name: "source",
            help: fieldHelp("trial", "source"),
            label: t("console.enrollment.trials.howHeard"),
            kind: "select",
            options: HEARD_FROM.map((x) => ({
              id: x.id,
              label: t.dynamic(`console.enrollment.trials.heard.${x.key}`, x.id),
            })),
          },
        ],
        validate: (v): Record<string, string> =>
          v.slotId ? {} : { slotId: t("console.enrollment.trials.chooseSession") },
      },
      {
        id: "child",
        title: t("console.enrollment.trials.stepChild"),
        fields: () => [
          {
            name: "childFirstName",
            label: t("console.enrollment.trials.firstName"),
            kind: "text",
            required: true,
          },
          {
            name: "childLastName",
            label: t("console.enrollment.trials.lastName"),
            kind: "text",
            required: true,
          },
          {
            name: "dateOfBirth",
            label: t("console.enrollment.trials.dob"),
            kind: "date",
            required: true,
          },
          {
            name: "gender",
            label: t("console.enrollment.trials.gender"),
            kind: "select",
            required: true,
            options: [
              { id: "female", label: t("console.enrollment.trials.female") },
              { id: "male", label: t("console.enrollment.trials.male") },
            ],
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.childFirstName.trim())
            e.childFirstName = t("console.enrollment.trials.enterFirstName");
          if (!v.childLastName.trim())
            e.childLastName = t("console.enrollment.trials.enterLastName");
          if (!/^\d{4}-\d{2}-\d{2}$/.test(v.dateOfBirth))
            e.dateOfBirth = t("console.enrollment.trials.enterDob");
          if (!v.gender) e.gender = t("console.enrollment.trials.chooseOne");
          return e;
        },
      },
      {
        id: "guardian",
        title: t("console.enrollment.trials.guardian"),
        fields: () => [
          {
            name: "guardianFirstName",
            label: t("console.enrollment.trials.firstName"),
            kind: "text",
            required: true,
          },
          {
            name: "guardianLastName",
            label: t("console.enrollment.trials.lastName"),
            kind: "text",
            required: true,
          },
          {
            name: "email",
            label: t("console.enrollment.trials.email"),
            kind: "email",
            required: true,
          },
          { name: "phone", label: t("console.enrollment.trials.phone"), kind: "phone" },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.guardianFirstName.trim())
            e.guardianFirstName = t("console.enrollment.trials.enterFirstName");
          if (!v.guardianLastName.trim())
            e.guardianLastName = t("console.enrollment.trials.enterLastName");
          if (!/^\S+@\S+\.\S+$/.test(v.email.trim()))
            e.email = t("console.enrollment.trials.enterEmail");
          return e;
        },
      },
    ],
  });

export function TrialInviteRoute() {
  const [params] = useSearchParams();
  const t = useT();
  const flow = useMemo(() => inviteFlow(t), [t]);
  const q = useTrialBoard();
  const invite = useInviteTrialCandidate();
  return (
    <CreateFlow
      data={q.data ? { board: q.data, slotId: params.get("slot") } : undefined}
      flow={flow}
      onSubmit={async (v) => {
        const c = await invite.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          slotId: v.slotId as TrialSlotId,
          child: {
            firstName: v.childFirstName.trim(),
            lastName: v.childLastName.trim(),
            dateOfBirth: v.dateOfBirth,
            gender: v.gender as Gender,
          },
          guardian: {
            firstName: v.guardianFirstName.trim(),
            lastName: v.guardianLastName.trim(),
            email: v.email.trim(),
            phone: v.phone.trim() || null,
          },
          source: v.source || null,
        });
        notify.success(t("console.enrollment.trials.invitationSent"), {
          description: `${c.child.firstName} · ${c.teamName}`,
        });
        return { to: `/teams/trials/${c.id}` };
      }}
    />
  );
}

// --- new trial session ----------------------------------------------------------------------------

interface SlotValues extends Record<string, unknown> {
  teamId: string | null;
  startsAt: string;
  durationMinutes: string;
  capacity: number | null;
  venue: string;
  idempotencyKey: string;
}

const slotFlow = (t: Translate) =>
  defineCreateFlow<SlotValues, TrialBoard>({
    id: "trials.session",
    resource: "leads",
    tier: "drawer",
    module: "M3",
    title: t("console.enrollment.trials.newSession"),
    description: t("console.enrollment.trials.sessionDescription"),
    submitLabel: t("console.enrollment.trials.scheduleSession"),
    review: false,
    draft: false,
    initialValues: (d) => ({
      teamId: d.teams.length === 1 ? d.teams[0]!.id : null,
      startsAt: "",
      durationMinutes: "60",
      capacity: 8,
      venue: "",
      idempotencyKey: crypto.randomUUID(),
    }),
    steps: [
      {
        id: "details",
        title: t("console.enrollment.trials.stepDetails"),
        fields: (d) => [
          {
            name: "teamId",
            label: t("console.enrollment.trials.team"),
            kind: "select",
            required: true,
            options: d.teams.map((x) => ({ id: x.id, label: x.name })),
            teams: d.teams.map((x) => ({
              id: x.id,
              name: x.name,
              sportKey: x.sportKey,
              group: x.branchName,
            })),
          },
          {
            name: "startsAt",
            label: t("console.enrollment.trials.starts"),
            kind: "datetime",
            required: true,
          },
          {
            name: "durationMinutes",
            label: t("console.enrollment.trials.length"),
            kind: "select",
            required: true,
            options: [
              { id: "45", label: t("console.enrollment.trials.min45") },
              { id: "60", label: t("console.enrollment.trials.hour1") },
              { id: "90", label: t("console.enrollment.trials.hour1half") },
            ],
          },
          {
            name: "capacity",
            help: fieldHelp("trialSession", "capacity"),
            label: t("console.enrollment.trials.places"),
            kind: "number",
            min: 1,
            max: 40,
            required: true,
          },
          {
            name: "venue",
            label: t("console.enrollment.trials.venue"),
            kind: "text",
            placeholder: t("console.enrollment.trials.venuePlaceholder"),
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.teamId) e.teamId = t("console.enrollment.trials.chooseTeam");
          if (!v.startsAt || Number.isNaN(Date.parse(v.startsAt)))
            e.startsAt = t("console.enrollment.trials.chooseStart");
          else if (Date.parse(v.startsAt) <= Date.now())
            e.startsAt = t("console.enrollment.trials.futureTime");
          if (!v.capacity || v.capacity < 1 || v.capacity > 40)
            e.capacity = t("console.enrollment.trials.placesRange");
          return e;
        },
      },
    ],
  });

export function TrialSlotCreateRoute() {
  const t = useT();
  const flow = useMemo(() => slotFlow(t), [t]);
  const q = useTrialBoard();
  const create = useCreateTrialSlot();
  return (
    <CreateFlow
      data={q.data}
      flow={flow}
      onSubmit={async (v) => {
        const s = await create.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          teamId: v.teamId as Id<"team">,
          startsAt: new Date(v.startsAt).toISOString(),
          durationMinutes: Number(v.durationMinutes),
          capacity: Number(v.capacity),
          venue: v.venue.trim() || null,
        });
        notify.success(t("console.enrollment.trials.sessionScheduled"), {
          description: `${s.teamName} · ${when(s)}`,
        });
        return { to: "/teams/trials?view=sessions" };
      }}
    />
  );
}
