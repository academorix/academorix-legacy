import type {
  CallAcademy,
  CallerRelation,
  ComplaintTopic,
  OversightSession,
  SafetyCallLogged,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useCallAcademy,
  useCallDesk,
  useCallLookup,
  useIntentKey,
  useLogComplaint,
  useLogSafetyCall,
  useLogUnlicensedOperator,
} from "@academorix/oversight-api/react";
import { CircleCheck, Handset, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Checkbox, Input, Label, ListBox, SearchField, TextField } from "@heroui/react";
import { useDeferredValue, useState } from "react";

import { AgentBar, DeskState, ProviderBanner, RecentCalls } from "@/components/call-desk/call-desk";
import { Ltr, OfficialLine } from "@/components/case-kit/case-kit";
import { FieldLabel } from "@/components/field-label/field-label";
import { CountedText } from "@/components/fields/fields";
import {
  BandChip,
  Fact,
  Facts,
  LicenceChip,
  OrgTile,
  Panel,
  QueryState,
} from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { LiveAsOf } from "@/components/live-feed/live-feed";
import { Notice } from "@/components/notice/notice";
import { Picker } from "@/components/picker/picker";
import { deskMode, loggableCallId, mmss, secondsRunning } from "@/functions/call-desk.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useTick } from "@/hooks/use-tick";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { useTextRef } from "@/functions/text-ref.function";
import { TextBlock } from "@/components/text-block/text-block";

/*
 * The call centre's desk (design canvas, board CcCallCentre): look an academy up on what a family
 * could read on the public register, say what the register says, log a complaint, log an
 * operator the register does not know, and hand a safety concern to the child protection line.
 * No child's name goes in any of it; the server keeps no text and no number as typed.
 *
 * The desk above the lookup is the call's state machine (`components/call-desk.tsx`): the provider, the
 * agent's availability, the queue, the call in hand and its wrap-up. While a call is open or being wrapped up,
 * every log made here is linked to it by `callId`; outside a call the lookup and the logs work as before.
 */

const TEXT_MAX = 1000;
const DESCRIPTION_MAX = 500;

function Script({ view, authority }: { view: CallAcademy; authority: string }) {
  const { t, text } = useI18n();
  const { time } = useFmt();
  const sentence = useTextRef();
  const extra = { academy: text(view.academy.name), authority };
  const s = view.script;
  return (
    <Panel title={t("oversight.calls.say")}>
      <p className="mb-3 text-xs text-muted">
        {t("oversight.calls.say.from", { time: time(view.readAt) })}
      </p>
      <div className="space-y-4 text-sm">
        <TextBlock className="font-medium">
          {sentence("oversight.callSay.", s.say, extra)}
        </TextBlock>
        {s.ifAsked ? (
          <div className="space-y-1">
            <p className="text-xs font-semibold text-muted">{t("oversight.calls.say.ifAsked")}</p>
            <p>{sentence("oversight.callIfAsked.", s.ifAsked, extra)}</p>
          </div>
        ) : null}
        {s.existingMembers ? (
          <div className="space-y-1">
            <p className="text-xs font-semibold text-muted">{t("oversight.calls.say.existing")}</p>
            <p>{sentence("oversight.callExisting.", s.existingMembers, extra)}</p>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

function PublicFacts({ view }: { view: CallAcademy }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const names = useNames();
  const f = view.facts;
  const measureUntil = f.licence.pausedUntil ?? f.measure?.until;
  const sports = f.sportsAges.length
    ? [...new Set(f.sportsAges.map((x) => t(`oversight.sport.${x.sport}`)))].join(", ")
    : f.sports.map((s) => t(`oversight.sport.${s}`)).join(", ");
  return (
    <Panel title={t("oversight.calls.facts")}>
      <div className="mb-4 flex items-center gap-2.5">
        <OrgTile initials={text(f.name).slice(0, 2)} tone="default" />
        <p className="font-semibold">{text(f.name)}</p>
      </div>
      <Facts>
        <Fact label={t("oversight.calls.fact.licence")}>
          <LicenceChip status={f.licence.status} />
          {measureUntil ? (
            <span className="mt-1 block text-xs text-muted">
              {t(
                f.licence.appealInProgress
                  ? "oversight.calls.fact.until"
                  : "oversight.calls.fact.untilNoAppeal",
                { date: date(measureUntil) },
              )}
            </span>
          ) : null}
        </Fact>
        <Fact label={t("oversight.calls.fact.number")}>
          <Ltr>{f.licence.number}</Ltr>
        </Fact>
        <Fact label={t("oversight.calls.fact.standards")}>
          {f.band ? <BandChip band={f.band} /> : t("oversight.calls.fact.standardsNone")}
        </Fact>
        <Fact label={t("oversight.calls.fact.sportsAges")}>
          {t("oversight.calls.fact.sportsAgesValue", {
            sports,
            from: f.ages.from,
            to: f.ages.to,
          })}
        </Fact>
        <Fact label={t("oversight.calls.fact.branch")}>
          {t("oversight.calls.fact.branchValue", {
            count: f.branches,
            place: f.place ? text(f.place) : names.area(f.areaId),
          })}
        </Fact>
        <Fact label={t("oversight.calls.fact.lastInspection")}>
          {f.lastInspection
            ? t("oversight.calls.fact.lastInspectionValue", {
                date: date(f.lastInspection.date),
                result: t(`oversight.publicResult.${f.lastInspection.result}`),
              })
            : "—"}
        </Fact>
        <Fact label={t("oversight.calls.fact.lead")}>
          {f.safeguardingLeadNamed
            ? t("oversight.calls.fact.leadNamed")
            : t("oversight.calls.fact.leadNotNamed")}
        </Fact>
      </Facts>
    </Panel>
  );
}

function History({ view }: { view: CallAcademy }) {
  const { t, text } = useI18n();
  const { date, n } = useFmt();
  return (
    <Panel
      aside={
        <span className="text-xs text-muted">
          {t("oversight.calls.history.count", { count: n(view.complaints.last12Months) })}
        </span>
      }
      title={t("oversight.calls.history.title")}
    >
      {view.complaints.items.length ? (
        <ul className="divide-y divide-separator text-sm">
          {view.complaints.items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
              <span className="min-w-0">
                <span className="block font-medium">
                  <Ltr>{c.id}</Ltr> · {t(`oversight.calls.topic.${c.topic}`)}
                </span>
                <span className="block text-xs text-muted">
                  {t("oversight.calls.history.line", {
                    date: date(c.on),
                    name: text(c.by.name),
                    status: t(`oversight.calls.history.status.${c.status}`),
                  })}
                </span>
              </span>
              <StatusChip
                icon={CircleCheck}
                label={
                  c.closed ? t("oversight.calls.history.closed") : t("oversight.calls.history.open")
                }
                tone={c.closed ? "success" : "accent"}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t("oversight.calls.history.empty")}</p>
      )}
    </Panel>
  );
}

function ComplaintForm({
  view,
  session,
  startedAt,
  callId,
  onSafety,
}: {
  view: CallAcademy;
  session: OversightSession;
  /** The call's start, while one is open or being wrapped up. */
  startedAt: string | undefined;
  /** The call this complaint is logged on (absent: logged outside a call). */
  callId: string | undefined;
  onSafety: () => void;
}) {
  const { t, text } = useI18n();
  const { n, time } = useFmt();
  const names = useNames();
  const log = useLogComplaint();
  const intent = useIntentKey();
  const [relation, setRelation] = useState<CallerRelation | null>(null);
  const [topic, setTopic] = useState<ComplaintTopic | null>(null);
  const [body, setBody] = useState("");
  const [phone, setPhone] = useState("");
  const [told, setTold] = useState(false);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [refused, setRefused] = useState<readonly string[]>([]);
  const authority = text(session.authority.name);
  const number = session.profile.emergencyNumbers[0]?.number ?? "";
  const reset = () => {
    setRelation(null);
    setTopic(null);
    setBody("");
    setPhone("");
    setTold(false);
  };
  return (
    <Panel
      aside={
        <span className="text-xs text-muted">
          {startedAt
            ? t("oversight.calls.complaint.sub", { time: time(startedAt) })
            : t("oversight.calls.complaint.noCall")}
        </span>
      }
      title={t("oversight.calls.complaint.title")}
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          setErrors([]);
          setRefused([]);
          log.mutate(
            {
              ...(callId ? { callId } : {}),
              academyId: view.academy.id,
              relation: relation ?? ("" as CallerRelation),
              topic: topic ?? ("" as ComplaintTopic),
              text: body,
              ...(phone.trim() ? { callbackNumber: phone } : {}),
              academyMayBeTold: told,
            },
            {
              intentKey: intent,
              onSuccess: (done) => {
                notify.success(t("oversight.calls.complaint.logged", { id: done.id }));
                reset();
              },
              onError: (error) => {
                if (isPersonRefusal(error)) setRefused(error.details.map((d) => d.field));
                else if (isApiError(error, "invalid_argument"))
                  setErrors(error.details.map((d) => d.field));
                else if (
                  isApiError(error, "failed_precondition") &&
                  error.reason === "call_not_open"
                )
                  notify.error(t("oversight.calls.refused.call_not_open"));
                else notify.error(t("oversight.calls.complaint.error"));
              },
            },
          );
        }}
      >
        <Notice kind="warning" title={t("oversight.calls.complaint.danger", { number })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Picker
            isRequired
            isInvalid={errors.includes("relation")}
            label={t("oversight.calls.complaint.relation")}
            options={(["parent_or_guardian", "athlete", "public", "other"] as const).map((r) => ({
              id: r,
              label: t(`oversight.calls.relation.${r}`),
            }))}
            value={relation}
            onChange={(id) => setRelation(id as CallerRelation | null)}
          />
          <Picker
            isRequired
            isInvalid={errors.includes("topic")}
            label={t("oversight.calls.complaint.topic")}
            options={(
              [
                "fees_refunds",
                "facilities",
                "coaching",
                "communication",
                "safety",
                "other",
              ] as const
            ).map((x) => ({ id: x, label: t(`oversight.calls.topic.${x}`) }))}
            value={topic}
            onChange={(id) => setTopic(id as ComplaintTopic | null)}
          />
        </div>
        <CountedText
          counter={t("oversight.issue.counter", { count: n(body.length), max: n(TEXT_MAX) })}
          description={t("oversight.calls.complaint.textNote")}
          errorMessage={
            refused.includes("text")
              ? t("oversight.person.refused")
              : errors.includes("text")
                ? t("oversight.calls.complaint.textError")
                : undefined
          }
          label={t("oversight.calls.complaint.text")}
          max={TEXT_MAX}
          rows={4}
          value={body}
          onChange={(v) => {
            setBody(v);
            setRefused([]);
          }}
        />
        <TextField
          fullWidth
          isInvalid={errors.includes("callbackNumber")}
          value={phone}
          onChange={setPhone}
        >
          <FieldLabel optional>{t("oversight.calls.complaint.callback")}</FieldLabel>
          <Input className="text-base sm:text-sm" dir="ltr" inputMode="tel" />
          <span className="text-xs text-muted">
            {errors.includes("callbackNumber")
              ? t("oversight.calls.complaint.callbackError")
              : t("oversight.calls.complaint.callbackNote")}
          </span>
        </TextField>
        <div className="space-y-1 text-sm">
          <p className="font-medium">{t("oversight.calls.complaint.passTo")}</p>
          <p>
            {t("oversight.calls.complaint.passToValue", {
              office: names.office(view.passTo.officeId),
            })}
          </p>
          <p className="text-xs text-muted">
            {t("oversight.calls.complaint.passToNote", {
              days: view.passTo.academyToldWithinWorkingDays,
            })}
          </p>
        </div>
        <Checkbox className="flex-row items-start gap-2.5" isSelected={told} onChange={setTold}>
          <Checkbox.Content className="items-start">
            <Checkbox.Control className="mt-1">
              <Checkbox.Indicator />
            </Checkbox.Control>
            <span className="block min-w-0 text-sm">
              {t("oversight.calls.complaint.consent", { authority })}
            </span>
          </Checkbox.Content>
        </Checkbox>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button size="sm" variant="ghost" onPress={onSafety}>
            <TriangleExclamation aria-hidden className="size-4" />
            {t("oversight.calls.complaint.safety")}
          </Button>
          <Button isPending={log.isPending} size="sm" type="submit" variant="primary">
            {t("oversight.calls.complaint.submit")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/** The safety concern (board CcCallCentre, third state): the caller is told, the line takes it. */
function Safety({
  academyId,
  callId,
  session,
  onBack,
}: {
  academyId: string | undefined;
  callId: string | undefined;
  session: OversightSession;
  onBack: () => void;
}) {
  const { t, text } = useI18n();
  const { time } = useFmt();
  const desk = useCallDesk();
  const log = useLogSafetyCall();
  const intent = useIntentKey();
  const [done, setDone] = useState<SafetyCallLogged | null>(null);
  const authority = text(session.authority.name);
  const number = session.profile.emergencyNumbers[0]?.number ?? "";
  const go = (handling: "transferred" | "self") =>
    log.mutate(
      { handling, ...(callId ? { callId } : {}), ...(academyId ? { academyId } : {}) },
      {
        intentKey: intent,
        onSuccess: setDone,
        onError: () => notify.error(t("oversight.calls.safety.error")),
      },
    );
  return (
    <Panel title={t("oversight.calls.safety.title")}>
      <div className="space-y-4 text-sm">
        <Notice kind="danger" role="alert" title={t("oversight.calls.safety.headline")}>
          {t("oversight.calls.safety.steps", { number })}
        </Notice>
        {done ? (
          <div className="space-y-2 rounded-surface border border-separator p-3">
            <p className="font-semibold">{t("oversight.calls.safety.keeps", { authority })}</p>
            <p>
              {done.handling === "transferred"
                ? t("oversight.calls.safety.keptTransferred", {
                    at: time(done.at),
                    transferred: time(done.at),
                    name: text(done.by.name),
                  })
                : t("oversight.calls.safety.keptSelf", {
                    at: time(done.at),
                    name: text(done.by.name),
                  })}
            </p>
            <p className="text-xs text-muted">{t("oversight.calls.safety.raised")}</p>
          </div>
        ) : (
          <>
            <div className="space-y-1">
              <p className="font-medium">{t("oversight.calls.safety.transfer")}</p>
              <p className="text-muted">{desk.data ? text(desk.data.childProtectionLine) : null}</p>
              <p className="text-xs text-muted">{t("oversight.calls.safety.line")}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                isPending={log.isPending}
                size="sm"
                variant="primary"
                onPress={() => go("transferred")}
              >
                <Handset aria-hidden className="size-4" />
                {t("oversight.calls.safety.doTransfer")}
              </Button>
              <Button
                isDisabled={log.isPending}
                size="sm"
                variant="secondary"
                onPress={() => go("self")}
              >
                {t("oversight.calls.safety.self")}
              </Button>
            </div>
          </>
        )}
        <Button size="sm" variant="ghost" onPress={onBack}>
          {t("oversight.calls.safety.back")}
        </Button>
      </div>
    </Panel>
  );
}

function NoMatch({
  query,
  callId,
  session,
  onAgain,
}: {
  query: string;
  callId: string | undefined;
  session: OversightSession;
  onAgain: () => void;
}) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const log = useLogUnlicensedOperator();
  const intent = useIntentKey();
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [phone, setPhone] = useState("");
  const [bad, setBad] = useState(false);
  const [person, setPerson] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <Panel title={t("oversight.calls.none.title")}>
      <div className="space-y-3 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <StatusChip
            icon={TriangleExclamation}
            label={t("oversight.calls.none.chip", { authority: text(session.authority.name) })}
            tone="warning"
          />
          <Ltr>{query}</Ltr>
        </p>
        <p>{t("oversight.calls.none.body")}</p>
        <p className="text-muted">{t("oversight.calls.none.ask")}</p>
        {done ? (
          <Notice kind="success" title={t("oversight.calls.none.logged")} />
        ) : open ? (
          <form
            noValidate
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              setBad(false);
              setPerson(false);
              log.mutate(
                {
                  ...(callId ? { callId } : {}),
                  description,
                  ...(phone.trim() ? { callbackNumber: phone } : {}),
                },
                {
                  intentKey: intent,
                  onSuccess: () => {
                    setDone(true);
                    notify.success(t("oversight.calls.none.logged"));
                  },
                  onError: (error) => {
                    if (isPersonRefusal(error)) setPerson(true);
                    else if (isApiError(error, "invalid_argument")) setBad(true);
                    else notify.error(t("oversight.calls.complaint.error"));
                  },
                },
              );
            }}
          >
            <CountedText
              counter={t("oversight.calls.none.descriptionCounter", {
                count: n(description.length),
                max: n(DESCRIPTION_MAX),
              })}
              errorMessage={
                person
                  ? t("oversight.person.refused")
                  : bad
                    ? t("oversight.calls.complaint.textError")
                    : undefined
              }
              label={t("oversight.calls.none.description")}
              max={DESCRIPTION_MAX}
              rows={3}
              value={description}
              onChange={(v) => {
                setDescription(v);
                setPerson(false);
              }}
            />
            <TextField fullWidth value={phone} onChange={setPhone}>
              <FieldLabel optional>{t("oversight.calls.complaint.callback")}</FieldLabel>
              <Input className="text-base sm:text-sm" dir="ltr" inputMode="tel" />
            </TextField>
            <Button isPending={log.isPending} size="sm" type="submit" variant="primary">
              {t("oversight.calls.none.log")}
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" onPress={() => setOpen(true)}>
              {t("oversight.calls.none.log")}
            </Button>
            <Button size="sm" variant="secondary" onPress={onAgain}>
              {t("oversight.calls.none.again")}
            </Button>
          </div>
        )}
        <p className="text-xs text-muted">{t("oversight.calls.none.alert")}</p>
      </div>
    </Panel>
  );
}

function AcademyDesk({
  academyId,
  callId,
  session,
  startedAt,
}: {
  academyId: string;
  callId: string | undefined;
  session: OversightSession;
  startedAt: string | undefined;
}) {
  const { text } = useI18n();
  const query = useCallAcademy(academyId);
  const [safety, setSafety] = useState(false);
  const authority = text(session.authority.name);
  return (
    <QueryState query={query} rows={8}>
      {(view) => (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            <PublicFacts view={view} />
            <Script authority={authority} view={view} />
          </div>
          <div className="space-y-4">
            {safety ? (
              <Safety
                academyId={academyId}
                callId={callId}
                session={session}
                onBack={() => setSafety(false)}
              />
            ) : (
              <ComplaintForm
                callId={callId}
                session={session}
                startedAt={startedAt}
                view={view}
                onSafety={() => setSafety(true)}
              />
            )}
            <History view={view} />
          </div>
        </div>
      )}
    </QueryState>
  );
}

export function CallsScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  // Read again at the pace the server asks for (`retryAfterSeconds`); paused by the browser in a hidden tab.
  const desk = useCallDesk();
  const [typed, setTyped] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const q = useDeferredValue(typed);
  const lookup = useCallLookup(q);
  const matches = lookup.data?.matches ?? [];
  const academyId = chosen ?? (matches.length === 1 ? matches[0]!.academy.id : null);
  const found = lookup.data?.outcome === "found" && q.trim().length >= 2;
  const d = desk.data;
  // Timers run between two answers of the desk, on this device's clock from the moment the answer arrived.
  const now = useTick(d !== undefined && deskMode(d) !== "idle");

  if (!d)
    return (
      <PageShell variant="list">
        <PageHeader
          description={t("oversight.calls.subtitle")}
          title={t("oversight.calls.title")}
        />
        <QueryState query={desk} rows={6}>
          {() => null}
        </QueryState>
      </PageShell>
    );
  // The call every log made here is linked to: the agent's own, while it is open or being wrapped up.
  const callId = loggableCallId(d.session);
  const startedAt = callId ? d.session?.startedAt : undefined;
  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <span className="flex flex-wrap items-center gap-3 text-sm">
            <LiveAsOf surface="calls" />
            {d.session?.state === "open" ? (
              <StatusChip
                icon={Handset}
                label={t("oversight.calls.onCall", {
                  time: mmss(secondsRunning(d.session.elapsedSeconds, desk.dataUpdatedAt, now)),
                })}
                tone="accent"
              />
            ) : null}
            <OfficialLine official={d.operator} />
          </span>
        }
        description={t("oversight.calls.subtitle")}
        title={t("oversight.calls.title")}
      />
      {/* A desk that could not be read again keeps its last state and says it is trying. */}
      {desk.isError ? (
        <Notice kind="warning" role="status" title={t("oversight.calls.refreshFailed")} />
      ) : null}
      <ProviderBanner provider={d.provider} />
      <AgentBar desk={d} />
      <DeskState answeredAt={desk.dataUpdatedAt} desk={d} now={now} />
      <SearchField
        aria-label={t("oversight.calls.search")}
        className="w-full sm:w-96"
        value={typed}
        variant="secondary"
        onChange={(v) => {
          setTyped(v);
          setChosen(null);
        }}
      >
        <Label>{t("oversight.calls.search")}</Label>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input className="text-base sm:text-sm" />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      {!found && lookup.data?.outcome !== "none" ? (
        <p className="text-sm text-muted">{t("oversight.calls.startHint")}</p>
      ) : null}
      {lookup.data?.outcome === "none" && q.trim().length >= 2 ? (
        <NoMatch
          callId={callId}
          query={lookup.data.query}
          session={session}
          onAgain={() => {
            setTyped("");
            setChosen(null);
          }}
        />
      ) : null}
      {found && matches.length > 1 && !chosen ? (
        <Panel title={t("oversight.calls.pick")}>
          <p className="mb-2 text-xs text-muted">
            {t("oversight.calls.matches", { count: matches.length })}
          </p>
          <ListBox aria-label={t("oversight.calls.pick")} selectionMode="none">
            {matches.map((m) => (
              <ListBox.Item
                key={m.academy.id}
                id={m.academy.id}
                textValue={`${text(m.academy.name)} ${m.licenceNumber}`}
                onAction={() => setChosen(m.academy.id)}
              >
                <span className="min-w-0 flex-1">
                  {text(m.academy.name)} · <Ltr>{m.licenceNumber}</Ltr>
                </span>
                <LicenceChip status={m.licenceStatus} />
              </ListBox.Item>
            ))}
          </ListBox>
        </Panel>
      ) : null}
      {found && academyId ? (
        <AcademyDesk
          academyId={academyId}
          callId={callId}
          session={session}
          startedAt={startedAt}
        />
      ) : null}
      <RecentCalls desk={d} />
    </PageShell>
  );
}
