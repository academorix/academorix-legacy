import {
  TRIAL_STAGE_LABEL,
  trialStage,
  type TrialBoard,
  type TrialCandidateView,
  type TrialDecision,
  type TrialSlotId,
  type TrialSlotView,
  type TrialStage,
} from "@academorix/api";
import {
  useConvertTrialCandidate,
  useCreateTrialSlot,
  useDecideTrialCandidate,
  useInviteTrialCandidate,
  useRecordTrialAttendance,
  useTrialBoard,
} from "@academorix/api/react";
import { sport, type Gender, type Id } from "@academorix/domain";
import { Calendar, Persons } from "@gravity-ui/icons";
import { Kanban } from "@heroui-pro/react/kanban";
import { Button, Chip, Label, TextArea, TextField, toast } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { useIsTeamScoped } from "@/lib/access";

import { errorMessage } from "../crud";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { FilterSelect, ALL } from "../filters";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatShortDate, formatTimeRange } from "../format";
import { plural } from "../labels";
import { PageShell, useUrlView, ViewSegment } from "../layout";
import { ToneChip } from "../tone-chip";
import { EmptyNote, ErrorNote, RowsSkeleton } from "../ui";

/*
 * /teams/trials — the trial board (canvas): invite → attend → outcome (offer / waitlist /
 * decline) → convert. Board = candidates by stage; Sessions = each team's trial sessions with
 * places. A candidate opens in a drawer (/teams/trials/:candidateId): attendance, the outcome
 * and "Convert to registration", which files a request in Enrollment › Registrations (the
 * existing flow creates the athlete, membership and first invoice on acceptance).
 * Invite (/teams/trials/invite) and New trial session (/teams/trials/sessions/new) are
 * CreateFlow drawers for the workspace. A coach sees his own teams' trials without guardian
 * contact details, marks attendance and records the outcome.
 */

const STAGES: readonly TrialStage[] = ["invited", "attended", "offer", "waitlist", "decline"];
const STAGE_TONE: Record<TrialStage, string> = {
  invited: "bg-default-500",
  attended: "bg-warning",
  offer: "bg-success",
  waitlist: "bg-accent",
  decline: "bg-danger",
};
const DECISIONS: readonly { id: TrialDecision; label: string }[] = [
  { id: "offer", label: "Offer a place" },
  { id: "waitlist", label: "Waitlist" },
  { id: "decline", label: "Decline" },
];
const when = (s: { startsAt: string; endsAt?: string }) =>
  `${formatShortDate(s.startsAt)}${s.endsAt ? ` · ${formatTimeRange(s.startsAt, s.endsAt)}` : ""}`;

export function TrialsView() {
  const navigate = useNavigate();
  const teamScoped = useIsTeamScoped();
  const q = useTrialBoard();
  const board = q.data;
  const [view, setView] = useUrlView<"board" | "sessions">("view", ["board", "sessions"], "board");
  const [team, setTeam] = useState<string>(ALL);
  const [text, setText] = useState("");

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

  return (
    <PageShell
      actions={
        board?.can.invite ? (
          <>
            <Button
              className="min-h-11 sm:min-h-9"
              size="sm"
              variant="secondary"
              onPress={() => void navigate("sessions/new")}
            >
              <Calendar aria-hidden className="size-4" />
              New trial session
            </Button>
            <Button
              className="min-h-11 sm:min-h-9"
              size="sm"
              onPress={() => void navigate("invite")}
            >
              Invite
            </Button>
          </>
        ) : null
      }
      description={
        board
          ? `${plural(candidates.filter((c) => trialStage(c) === "invited").length, "invited trialist")} · ${plural(slots.filter((s) => !s.past).length, "upcoming session")}${teamScoped ? " · your teams" : ""}`
          : undefined
      }
      filterCount={Number(team !== ALL)}
      filters={
        <FilterSelect
          allLabel="All teams"
          label="Team"
          options={(board?.teams ?? []).map((t) => ({
            id: t.id,
            label: t.name,
            description: t.branchName,
          }))}
          value={team}
          onChange={setTeam}
        />
      }
      search={{
        value: text,
        onChange: setText,
        label: "Search trialists",
        placeholder: "Child, team or guardian",
      }}
      title="Trials"
      variant="canvas"
      views={
        <ViewSegment
          ariaLabel="View"
          options={[
            { id: "board", label: "Board" },
            { id: "sessions", label: "Sessions" },
          ]}
          value={view}
          onChange={setView}
        />
      }
    >
      {q.isPending ? (
        <RowsSkeleton label="Loading trials" />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : view === "board" ? (
        candidates.length ? (
          <StageBoard candidates={candidates} onOpen={(c) => void navigate(c.id)} />
        ) : (
          <EmptyNote illustration="onboarding" title="No trialists yet">
            {board!.can.invite
              ? "Invite a child to a trial session — they appear here as they move from invited to an outcome."
              : "Trialists for your teams appear here once the front desk invites them."}
          </EmptyNote>
        )
      ) : (
        <Sessions
          board={board!}
          slots={slots}
          onInvite={(s) => void navigate(`invite?slot=${s.id}`)}
        />
      )}
    </PageShell>
  );
}

function StageBoard({
  candidates,
  onOpen,
}: {
  candidates: readonly TrialCandidateView[];
  onOpen: (c: TrialCandidateView) => void;
}) {
  return (
    <Kanban aria-label="Trial board" className="h-full min-h-0" size="sm">
      {STAGES.map((stage) => {
        const items = candidates.filter((c) => trialStage(c) === stage);
        return (
          <Kanban.Column key={stage}>
            <Kanban.ColumnHeader>
              <Kanban.ColumnIndicator className={STAGE_TONE[stage]} />
              <Kanban.ColumnTitle>{TRIAL_STAGE_LABEL[stage]}</Kanban.ColumnTitle>
              <Kanban.ColumnCount>{items.length}</Kanban.ColumnCount>
            </Kanban.ColumnHeader>
            <Kanban.ColumnBody>
              <Kanban.CardList
                aria-label={`${TRIAL_STAGE_LABEL[stage]} trialists`}
                items={items}
                renderEmptyState={() => <span className="type-small text-muted">Nobody here</span>}
                onAction={(key) => {
                  const c = items.find((x) => x.id === key);
                  if (c) onOpen(c);
                }}
              >
                {(c) => (
                  <Kanban.Card id={c.id} textValue={`${c.child.firstName} ${c.child.lastName}`}>
                    <CandidateCard c={c} />
                  </Kanban.Card>
                )}
              </Kanban.CardList>
            </Kanban.ColumnBody>
          </Kanban.Column>
        );
      })}
    </Kanban>
  );
}

function CandidateCard({ c }: { c: TrialCandidateView }) {
  return (
    <div className="flex min-h-11 flex-col gap-1.5">
      <span className="font-medium">
        {c.child.firstName} {c.child.lastName}
        <span className="text-muted">, {c.child.age}</span>
      </span>
      <span className="type-small text-muted">
        <Persons aria-hidden className="me-1 inline size-3" />
        {c.teamName} · {formatShortDate(c.startsAt)}
      </span>
      <span className="flex flex-wrap items-center gap-1">
        {c.status === "no_show" ? <ToneChip label="No-show" tone="danger" /> : null}
        {c.registrationId ? <ToneChip label="Registration sent" tone="success" /> : null}
        {c.source ? (
          <Chip size="sm" variant="soft">
            <Chip.Label>{c.source}</Chip.Label>
          </Chip>
        ) : null}
      </span>
    </div>
  );
}

function Sessions({
  board,
  slots,
  onInvite,
}: {
  board: TrialBoard;
  slots: readonly TrialSlotView[];
  onInvite: (s: TrialSlotView) => void;
}) {
  if (!slots.length)
    return (
      <EmptyNote illustration="empty-schedule" title="No trial sessions">
        {board.can.schedule
          ? "Schedule one with “New trial session”."
          : "None scheduled for your teams."}
      </EmptyNote>
    );
  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <ul className="grid grid-cols-1 gap-3 pb-4 md:grid-cols-2 xl:grid-cols-3">
        {slots.map((s) => {
          const full = s.invited >= s.capacity;
          return (
            <li
              key={s.id}
              className="flex min-w-0 flex-col gap-3 rounded-lg border border-separator bg-surface p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{s.teamName}</p>
                  <p className="type-small text-muted">
                    {sport(s.sportKey).name} · {s.branchName}
                  </p>
                </div>
                {s.past ? (
                  <ToneChip label="Done" tone="default" />
                ) : full ? (
                  <ToneChip label="Full" tone="warning" />
                ) : (
                  <ToneChip label="Open" tone="success" />
                )}
              </div>
              <p className="text-sm tabular-nums">{when(s)}</p>
              <p className="type-small text-muted [overflow-wrap:anywhere]">{s.venue}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="type-small tabular-nums">
                  {s.invited}/{s.capacity} invited{s.past ? ` · ${s.attended} came` : ""}
                </span>
                {board.can.invite && !s.past && !full ? (
                  <Button
                    className="min-h-11 sm:min-h-9"
                    size="sm"
                    variant="secondary"
                    onPress={() => onInvite(s)}
                  >
                    Invite to this session
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// --- candidate drawer ---------------------------------------------------------------------------

export function TrialCandidateRoute() {
  const { candidateId } = useParams();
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
      toast.success(done);
      return true;
    } catch (e) {
      toast.danger("Couldn't save", { description: errorMessage(e) });
      return false;
    }
  };
  const saveDecision = async () => {
    setTried(true);
    if (!c || !decision || (decision === "decline" && !note.trim())) return;
    if (
      await act(
        () => decide.mutateAsync({ candidateId: c.id, decision, note: note.trim() || null }),
        `Outcome saved: ${DECISIONS.find((d) => d.id === decision)!.label}`,
      )
    ) {
      setDecision(null);
      setNote("");
      setTried(false);
    }
  };

  return (
    <RouteDrawer ariaLabel={c ? `${c.child.firstName} ${c.child.lastName}` : "Trialist"} size="md">
      {q.isError ? (
        <ResourceDrawer hideCancel title="Trialist">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : !c ? (
        <ResourceDrawer hideCancel title={q.isPending ? "Loading…" : "Trialist not found"}>
          {q.isPending ? <RowsSkeleton label="Loading trialist" rows={4} /> : null}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel="Close"
          meta={
            <ToneChip
              label={TRIAL_STAGE_LABEL[trialStage(c)]}
              tone={
                trialStage(c) === "decline"
                  ? "danger"
                  : trialStage(c) === "offer"
                    ? "success"
                    : "default"
              }
            />
          }
          primary={
            c.can.convert
              ? {
                  label: "Convert to registration",
                  isPending: convert.isPending,
                  onPress: () =>
                    void act(
                      () => convert.mutateAsync({ candidateId: c.id }),
                      "Registration request filed",
                    ),
                }
              : undefined
          }
          subtitle={`${c.teamName} trial · ${when(c)}`}
          title={`${c.child.firstName} ${c.child.lastName}`}
        >
          <div className="space-y-6">
            <DrawerFacts
              items={[
                {
                  label: "Age",
                  value: `${c.child.age} · born ${formatShortDate(c.child.dateOfBirth)}`,
                },
                { label: "Source", value: c.source ?? "—" },
                {
                  label: "Guardian",
                  wide: true,
                  value: c.guardian ? (
                    <>
                      {c.guardian.name}
                      <span className="type-small block text-muted">
                        {[c.guardian.email, c.guardian.phone].filter(Boolean).join(" · ")}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted">Contact details stay with the front desk.</span>
                  ),
                },
                ...(c.note ? [{ label: "Note", value: c.note, wide: true }] : []),
              ]}
            />
            <DrawerSection title="Attendance">
              {c.can.attend ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    className="min-h-11 sm:min-h-9"
                    isDisabled={c.status === "attended"}
                    variant={c.status === "attended" ? "primary" : "secondary"}
                    onPress={() =>
                      void act(
                        () => attend.mutateAsync({ candidateId: c.id, attended: true }),
                        "Marked attended",
                      )
                    }
                  >
                    Attended
                  </Button>
                  <Button
                    className="min-h-11 sm:min-h-9"
                    isDisabled={c.status === "no_show"}
                    variant={c.status === "no_show" ? "danger" : "tertiary"}
                    onPress={() =>
                      void act(
                        () => attend.mutateAsync({ candidateId: c.id, attended: false }),
                        "Marked no-show",
                      )
                    }
                  >
                    No-show
                  </Button>
                </div>
              ) : (
                <p className="type-small text-muted">
                  {c.status === "attended"
                    ? "Attended."
                    : c.status === "no_show"
                      ? "Didn't come."
                      : "Attendance can be recorded once the session starts."}
                </p>
              )}
            </DrawerSection>
            <DrawerSection title="Outcome">
              {c.can.decide ? (
                <div className="space-y-3">
                  <div aria-label="Outcome" className="flex flex-wrap gap-2" role="group">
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
                          {decision === "decline" ? "Reason for the family" : "Note (optional)"}
                        </Label>
                        <TextArea maxLength={500} rows={3} />
                      </TextField>
                      <Button
                        className="min-h-11 sm:min-h-9"
                        isPending={decide.isPending}
                        onPress={() => void saveDecision()}
                      >
                        Save outcome
                      </Button>
                    </>
                  ) : null}
                </div>
              ) : (
                <p className="type-small text-muted">
                  {c.decision
                    ? `${DECISIONS.find((d) => d.id === c.decision)!.label}${c.registrationId ? " — registration request filed." : "."}`
                    : "The outcome follows attendance."}
                </p>
              )}
            </DrawerSection>
            {c.registrationId ? (
              <DrawerSection title="Registration">
                {teamScoped ? (
                  <p className="type-small text-muted">
                    The front desk is processing the registration.
                  </p>
                ) : (
                  <Link
                    className="text-sm font-medium text-link"
                    to={`/enrollment/registrations/${c.registrationId}`}
                  >
                    Open the registration request
                  </Link>
                )}
              </DrawerSection>
            ) : c.decision === "offer" && !teamScoped ? (
              <p className="type-small text-muted">
                Converting files a registration request for {c.teamName}. Accepting it in Enrollment
                › Registrations creates the athlete, the membership and the first invoice.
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

const inviteFlow = defineCreateFlow<InviteValues, { board: TrialBoard; slotId: string | null }>({
  id: "trials.invite",
  resource: "leads",
  tier: "drawer",
  module: "M3",
  title: "Invite to a trial",
  description: "The guardian gets the invitation with the session's time and place.",
  submitLabel: "Send invitation",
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
      title: "Session",
      fields: (d) => [
        {
          name: "slotId",
          label: "Trial session",
          kind: "select",
          required: true,
          options: d.board.slots
            .filter((s) => !s.past && s.invited < s.capacity)
            .map((s) => ({ id: s.id, label: `${s.teamName} · ${when(s)}` })),
        },
        {
          name: "source",
          label: "How they heard",
          kind: "select",
          options: ["Website", "Referral", "Open day", "Social", "Walk-in"].map((x) => ({
            id: x,
            label: x,
          })),
        },
      ],
      validate: (v): Record<string, string> => (v.slotId ? {} : { slotId: "Choose a session." }),
    },
    {
      id: "child",
      title: "Child",
      fields: () => [
        { name: "childFirstName", label: "First name", kind: "text", required: true },
        { name: "childLastName", label: "Last name", kind: "text", required: true },
        { name: "dateOfBirth", label: "Date of birth", kind: "date", required: true },
        {
          name: "gender",
          label: "Gender",
          kind: "select",
          required: true,
          options: [
            { id: "female", label: "Female" },
            { id: "male", label: "Male" },
          ],
        },
      ],
      validate: (v): Record<string, string> => {
        const e: Record<string, string> = {};
        if (!v.childFirstName.trim()) e.childFirstName = "Enter a first name.";
        if (!v.childLastName.trim()) e.childLastName = "Enter a last name.";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v.dateOfBirth)) e.dateOfBirth = "Enter the date of birth.";
        if (!v.gender) e.gender = "Choose one.";
        return e;
      },
    },
    {
      id: "guardian",
      title: "Guardian",
      fields: () => [
        { name: "guardianFirstName", label: "First name", kind: "text", required: true },
        { name: "guardianLastName", label: "Last name", kind: "text", required: true },
        { name: "email", label: "Email", kind: "email", required: true },
        { name: "phone", label: "Phone", kind: "phone" },
      ],
      validate: (v): Record<string, string> => {
        const e: Record<string, string> = {};
        if (!v.guardianFirstName.trim()) e.guardianFirstName = "Enter a first name.";
        if (!v.guardianLastName.trim()) e.guardianLastName = "Enter a last name.";
        if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) e.email = "Enter a valid email.";
        return e;
      },
    },
  ],
});

export function TrialInviteRoute() {
  const [params] = useSearchParams();
  const q = useTrialBoard();
  const invite = useInviteTrialCandidate();
  return (
    <CreateFlow
      data={q.data ? { board: q.data, slotId: params.get("slot") } : undefined}
      flow={inviteFlow}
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
        toast.success("Invitation sent", { description: `${c.child.firstName} · ${c.teamName}` });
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

const slotFlow = defineCreateFlow<SlotValues, TrialBoard>({
  id: "trials.session",
  resource: "leads",
  tier: "drawer",
  module: "M3",
  title: "New trial session",
  description: "A session trialists can be invited to. The team's coaches run it.",
  submitLabel: "Schedule session",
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
      title: "Details",
      fields: (d) => [
        {
          name: "teamId",
          label: "Team",
          kind: "select",
          required: true,
          options: d.teams.map((t) => ({ id: t.id, label: t.name })),
        },
        { name: "startsAt", label: "Starts", kind: "datetime", required: true },
        {
          name: "durationMinutes",
          label: "Length",
          kind: "select",
          required: true,
          options: [
            { id: "45", label: "45 minutes" },
            { id: "60", label: "1 hour" },
            { id: "90", label: "1½ hours" },
          ],
        },
        { name: "capacity", label: "Places", kind: "number", min: 1, max: 40, required: true },
        { name: "venue", label: "Venue", kind: "text", placeholder: "The branch's address" },
      ],
      validate: (v): Record<string, string> => {
        const e: Record<string, string> = {};
        if (!v.teamId) e.teamId = "Choose the team.";
        if (!v.startsAt || Number.isNaN(Date.parse(v.startsAt)))
          e.startsAt = "Choose when it starts.";
        else if (Date.parse(v.startsAt) <= Date.now()) e.startsAt = "Pick a future time.";
        if (!v.capacity || v.capacity < 1 || v.capacity > 40) e.capacity = "1 to 40 places.";
        return e;
      },
    },
  ],
});

export function TrialSlotCreateRoute() {
  const q = useTrialBoard();
  const create = useCreateTrialSlot();
  return (
    <CreateFlow
      data={q.data}
      flow={slotFlow}
      onSubmit={async (v) => {
        const s = await create.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          teamId: v.teamId as Id<"team">,
          startsAt: new Date(v.startsAt).toISOString(),
          durationMinutes: Number(v.durationMinutes),
          capacity: Number(v.capacity),
          venue: v.venue.trim() || null,
        });
        toast.success("Trial session scheduled", { description: `${s.teamName} · ${when(s)}` });
        return { to: "/teams/trials?view=sessions" };
      }}
    />
  );
}
