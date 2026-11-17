import {
  isApiError,
  type AcademyRequest,
  type AcademyRequestRow,
  type BadgePlace,
  type BadgeView,
} from "@academorix/oversight-api";
import {
  useAcademyBadge,
  useAcademyRequest,
  useAcademyRequests,
  useAskRequestQuestion,
  useIntentKey,
  useRefuseRequest,
  useSaveAcademyBadge,
  useShareRequest,
  useWithdrawRequestShare,
} from "@academorix/oversight-api/react";
import { CircleCheck, Comment, Eye, Xmark } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  CheckboxGroup,
  Description,
  FieldError,
  Label,
  Switch,
  TextArea,
  TextField,
} from "@heroui/react";
import { Stepper } from "@heroui-pro/react/stepper";
import { useState } from "react";
import { useParams } from "react-router";

import {
  SidePerson,
  SideState,
  useAcademyLine,
  useAcademySideContext,
} from "@/components/academy-side-kit";
import { useEditGuard } from "@/components/conflict-guard";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { CountedText } from "@/components/fields";
import { Fact, Facts, LicenceChip, Panel, PersonLine, QueryState } from "@/components/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { PageHeader } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { Notice } from "@/components/notice";
import { OverlayCancel, OverlayConfirm, OverlaySheet } from "@/components/overlay";
import { Pressable } from "@/components/pressable";
import { useRequestWords } from "@/components/request-kit";
import { SuccessState } from "@/components/success-state";
import { VerifiedMark } from "@/components/verified-mark";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { isPersonRefusal } from "@/lib/person";
import { Code } from "@/components/public-layout";

/*
 * The academy's side: requests and the badge (design canvas, boards AcRequest and AcBadge).
 *
 * A named record request is answered here, in one of three ways: share exactly the records asked
 * for (names stay out: athletes are references, and what a request does not name cannot be
 * chosen), ask a question, or refuse with a reason the authority reads. Sharing moves the
 * officials' request to "shared" with the owner named; refusing moves it to "refused" with the
 * reason; a share can be withdrawn while it is readable. Medical and safeguarding records are
 * never part of a request.
 *
 * The badge is the authority's mark on the academy's own website: it follows the register's band
 * and licence by itself, shows the band word and never the score, and goes away by itself.
 */

const STATE_TONE = {
  waiting: "waiting",
  question: "waiting",
  shared: "done",
  refused: "problem",
  withdrawn: "quiet",
  ended: "quiet",
} as const;

function RequestChip({ state }: { state: AcademyRequestRow["state"] }) {
  const { td } = useI18n();
  return (
    <SideState
      label={td(`oversight.academySide.requests.state.${state}`, "")}
      tone={STATE_TONE[state]}
    />
  );
}

export function AcademySideRequestsScreen() {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const words = useRequestWords();
  const query = useAcademyRequests();
  const side = useAcademySideContext();
  const columns: SummaryColumn<AcademyRequestRow>[] = [
    {
      id: "request",
      header: t("oversight.academySide.requests.col.request"),
      cell: (r) => (
        <Pressable
          className="block min-w-0 text-start font-medium"
          href={`/academy-side/requests/${r.id}`}
          look="text"
        >
          <Code>{r.id}</Code>
          <span className="block text-xs font-normal text-muted">{words.kind(r.recordKind)}</span>
        </Pressable>
      ),
    },
    {
      id: "from",
      header: t("oversight.academySide.requests.col.from"),
      cell: (r) => <PersonLine person={r.askedBy} />,
    },
    {
      id: "received",
      header: t("oversight.academySide.requests.col.received"),
      cell: (r) => `${date(r.receivedAt)} ${time(r.receivedAt)}`,
    },
    {
      id: "by",
      header: t("oversight.academySide.requests.col.answerBy"),
      cell: (r) => (r.answerBy ? date(r.answerBy) : ""),
    },
    {
      id: "state",
      header: t("oversight.academySide.requests.col.status"),
      cell: (r) => <RequestChip state={r.state} />,
    },
  ];
  return (
    <div className="space-y-5">
      <PageHeader
        description={t("oversight.academySide.requests.description", {
          authority: side.authority.shortName,
          academy: text(side.academy.name),
        })}
        title={t("oversight.academySide.nav.requests")}
      />
      <QueryState query={query} rows={6}>
        {(data) =>
          data.requests.length === 0 ? (
            <EmptyState
              title={t("oversight.academySide.requests.empty.title")}
              why={t("oversight.academySide.requests.empty.why", {
                authority: side.authority.shortName,
              })}
            />
          ) : (
            <Panel title={t("oversight.academySide.requests.list")}>
              <SummaryTable
                caption={t("oversight.academySide.requests.list")}
                columns={columns}
                getRowId={(r) => r.id}
                minWidth={700}
                rows={data.requests}
              />
            </Panel>
          )
        }
      </QueryState>
    </div>
  );
}

/* ------------------------------------------------------------------------- the three answers */

function ShareSheet({ request, onClose }: { request: AcademyRequest; onClose: () => void }) {
  const { t, text, td } = useI18n();
  const { n } = useFmt();
  const line = useAcademyLine();
  const share = useShareRequest();
  // One intent per open sheet: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const asked = request.records.filter((r) => r.asked);
  const [chosen, setChosen] = useState<string[]>(asked.map((r) => r.id));
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const side = useAcademySideContext();
  const authority = side.authority.shortName;
  const preview = asked[0]?.preview;
  const asker = text(request.askedBy.name);

  const table: SummaryColumn<{ athleteRef: string }>[] = [
    {
      id: "athlete",
      header: t("oversight.academySide.requests.preview.athlete"),
      cell: (r) => (
        <bdi className="font-mono" dir="ltr">
          {r.athleteRef}
        </bdi>
      ),
    },
    {
      id: "attendance",
      header: t("oversight.academySide.requests.preview.attendance"),
      cell: () => t("oversight.academySide.requests.preview.present"),
    },
  ];

  const body = done ? (
    <SuccessState
      links={[{ label: t("oversight.academySide.nav.share"), href: "/academy-side/share" }]}
      next={t("oversight.academySide.requests.share.next", {
        name: asker,
        days: request.readDays,
        families: n(request.families),
      })}
      title={t("oversight.academySide.requests.share.done", { id: request.id })}
      onFinish={onClose}
    />
  ) : (
    <div className="space-y-4">
      <Stepper
        currentStep={step}
        size="sm"
        aria-label={t("oversight.academySide.requests.share.steps")}
      >
        {(["choose", "check"] as const).map((s) => (
          <Stepper.Step key={s}>
            <Stepper.Indicator />
            <Stepper.Content>
              <Stepper.Title className="text-xs sm:text-sm">
                {td(`oversight.academySide.requests.share.step.${s}`, "")}
              </Stepper.Title>
            </Stepper.Content>
            <Stepper.Separator />
          </Stepper.Step>
        ))}
      </Stepper>
      {step === 0 ? (
        <>
          <p className="text-sm text-muted">
            {t("oversight.academySide.requests.share.only", { id: request.id })}
          </p>
          <CheckboxGroup value={chosen} onChange={setChosen}>
            <Label className="sr-only">{t("oversight.academySide.requests.share.records")}</Label>
            <div className="space-y-2">
              {request.records.map((r) => (
                <Checkbox key={r.id} isDisabled={!r.asked} value={r.id}>
                  <Checkbox.Content className="items-start">
                    <Checkbox.Control className="mt-0.5">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span className="flex min-w-0 flex-col items-start gap-0.5">
                      <Label className="block text-sm font-medium">{line(r.title)}</Label>
                      <span className="block text-xs text-muted">
                        {r.asked
                          ? t("oversight.academySide.requests.share.askedFor")
                          : `${t("oversight.academySide.requests.share.notAsked")} · ${line(r.notAsked)}`}
                      </span>
                    </span>
                  </Checkbox.Content>
                </Checkbox>
              ))}
            </div>
          </CheckboxGroup>
        </>
      ) : (
        <>
          <Notice
            title={t("oversight.academySide.requests.share.check", {
              authority,
              id: request.id,
            })}
          >
            {t("oversight.academySide.requests.share.how", { days: request.readDays })}
          </Notice>
          <p className="text-sm">
            {t("oversight.academySide.requests.share.reads", {
              name: asker,
              families: n(request.families),
            })}
          </p>
        </>
      )}
      {preview ? (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">
            {t("oversight.academySide.requests.share.see", { authority })}
          </h3>
          <p className="text-xs text-muted">
            {line(preview.title)} ·{" "}
            {t("oversight.academySide.requests.preview.present.line", {
              count: preview.present,
              adults: preview.adults.map((a) => text(a.name)).join(", "),
            })}
          </p>
          <SummaryTable
            caption={t("oversight.academySide.requests.preview.caption")}
            columns={table}
            getRowId={(r) => r.athleteRef}
            minWidth={320}
            rows={preview.rows}
          />
          <p className="text-xs text-muted">
            {t("oversight.academySide.requests.preview.of", {
              shown: n(preview.rows.length),
              total: n(preview.present),
              more: n(preview.more),
            })}
          </p>
        </section>
      ) : null}
    </div>
  );

  return (
    <OverlaySheet
      footer={
        done ? undefined : (
          <>
            <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
            {step === 0 ? (
              <Button
                isDisabled={chosen.length === 0}
                size="sm"
                variant="primary"
                onPress={() => setStep(1)}
              >
                {t("oversight.academySide.requests.share.toCheck")}
              </Button>
            ) : (
              <>
                <Button size="sm" variant="tertiary" onPress={() => setStep(0)}>
                  {t("oversight.pilot.back")}
                </Button>
                <Button
                  isPending={share.isPending}
                  size="sm"
                  variant="primary"
                  onPress={() =>
                    share.mutate(
                      { requestId: request.id, recordIds: chosen },
                      {
                        intentKey: intent,
                        onSuccess: () => setDone(true),
                        onError: () => notify.error(t("oversight.state.error.title")),
                      },
                    )
                  }
                >
                  {t("oversight.academySide.requests.share.send", { id: request.id })}
                </Button>
              </>
            )}
          </>
        )
      }
      kicker={request.id}
      title={t("oversight.academySide.requests.share.title", { id: request.id })}
      onClose={onClose}
    >
      {body}
    </OverlaySheet>
  );
}

function RefuseSheet({ request, onClose }: { request: AcademyRequest; onClose: () => void }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const refuse = useRefuseRequest();
  // One intent per open sheet: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [person, setPerson] = useState(false);
  const { min, max } = request.reasonLength;
  const authority = useAcademySideContext().authority.shortName;
  return (
    <OverlaySheet
      dirty={reason !== ""}
      footer={
        <>
          <OverlayCancel>{t("oversight.pilot.back")}</OverlayCancel>
          <Button
            isPending={refuse.isPending}
            size="sm"
            variant="danger"
            onPress={() => {
              setInvalid(false);
              setPerson(false);
              refuse.mutate(
                { requestId: request.id, reason },
                {
                  intentKey: intent,
                  onSuccess: () => {
                    notify.success(t("oversight.academySide.requests.refuse.done"));
                    onClose();
                  },
                  onError: (error) => {
                    if (isPersonRefusal(error)) setPerson(true);
                    else if (isApiError(error, "invalid_argument")) setInvalid(true);
                    else notify.error(t("oversight.state.error.title"));
                  },
                },
              );
            }}
          >
            {t("oversight.academySide.requests.refuse.send")}
          </Button>
        </>
      }
      kicker={request.id}
      title={t("oversight.academySide.requests.refuse.title", { id: request.id })}
      onClose={onClose}
    >
      <CountedText
        counter={t("oversight.academySide.requests.refuse.counter", {
          count: n(reason.trim().length),
          min: n(min),
          max: n(max),
          authority,
        })}
        errorMessage={
          person
            ? t("oversight.person.refused")
            : invalid
              ? t("oversight.academySide.requests.refuse.error", { min: n(min), max: n(max) })
              : undefined
        }
        label={t("oversight.academySide.requests.refuse.label")}
        max={max}
        value={reason}
        onChange={(v) => {
          setReason(v);
          setInvalid(false);
          setPerson(false);
        }}
      />
      <Notice title={t("oversight.academySide.requests.refuse.then", { authority })}>
        {t("oversight.academySide.requests.refuse.channel")}
      </Notice>
    </OverlaySheet>
  );
}

function QuestionSheet({ request, onClose }: { request: AcademyRequest; onClose: () => void }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const ask = useAskRequestQuestion();
  // One intent per open sheet: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const [question, setQuestion] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [person, setPerson] = useState(false);
  const authority = useAcademySideContext().authority.shortName;
  return (
    <OverlaySheet
      dirty={question !== ""}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isPending={ask.isPending}
            size="sm"
            variant="primary"
            onPress={() => {
              setPerson(false);
              ask.mutate(
                { requestId: request.id, question },
                {
                  intentKey: intent,
                  onSuccess: () => {
                    notify.success(t("oversight.academySide.requests.question.done"));
                    onClose();
                  },
                  onError: (error) => (isPersonRefusal(error) ? setPerson(true) : setInvalid(true)),
                },
              );
            }}
          >
            {t("oversight.academySide.requests.question.send")}
          </Button>
        </>
      }
      kicker={request.id}
      title={t("oversight.academySide.requests.question.title", { authority })}
      onClose={onClose}
    >
      <TextField
        isRequired
        className="w-full"
        isInvalid={invalid || person}
        value={question}
        onChange={(v) => {
          setQuestion(v);
          setInvalid(false);
          setPerson(false);
        }}
      >
        <Label>{t("oversight.academySide.requests.question.label")}</Label>
        <TextArea className="text-base sm:text-sm" maxLength={500} rows={4} />
        <Description>
          {t("oversight.academySide.requests.question.goes", { name: text(request.askedBy.name) })}
        </Description>
        <FieldError>
          {person
            ? t("oversight.person.refused")
            : t("oversight.academySide.requests.question.error")}
        </FieldError>
      </TextField>
      <p className="text-sm text-muted">
        {request.answerBy
          ? t("oversight.academySide.requests.question.date", {
              date: date(request.answerBy),
              authority,
            })
          : ""}
      </p>
    </OverlaySheet>
  );
}

/* ------------------------------------------------------------------------ one request */

function RequestBody({ request }: { request: AcademyRequest }) {
  const { t, text, td } = useI18n();
  const { date, time, n } = useFmt();
  const words = useRequestWords();
  const line = useAcademyLine();
  const side = useAcademySideContext();
  const withdraw = useWithdrawRequestShare();
  const withdrawKey = useIntentKey();
  const [sheet, setSheet] = useState<"share" | "ask" | "refuse" | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const authority = side.authority.shortName;
  const asked = request.records.find((r) => r.id === request.askedRecordId);
  const sample = asked?.preview?.rows[0]?.athleteRef;
  return (
    <div className="space-y-5">
      <Panel
        aside={<RequestChip state={request.state} />}
        title={t("oversight.academySide.requests.detail.title")}
      >
        <p className="-mt-2 mb-3 text-sm text-muted">
          {t("oversight.academySide.requests.detail.line", {
            id: request.id,
            authority,
            date: date(request.receivedAt),
            time: time(request.receivedAt),
          })}
        </p>
        {request.families > 0 && request.state === "waiting" ? (
          <div className="mb-4">
            <Notice title={t("oversight.academySide.requests.detail.family")}>
              {t("oversight.academySide.requests.detail.familyBody", {
                families: n(request.families),
                authority,
              })}
            </Notice>
          </div>
        ) : null}
        <h3 className="mb-2 text-sm font-semibold">
          {t("oversight.academySide.requests.detail.asks", { authority })}
        </h3>
        <Facts>
          <Fact label={t("oversight.academySide.requests.detail.record")}>
            {words.kind(request.recordKind)}
          </Fact>
          <Fact label={t("oversight.academySide.requests.detail.which")}>
            {words.scope({
              recordKind: request.recordKind,
              scope: request.scope,
              reasonText: request.reasonText,
              reason: request.reason,
              includeIdentity: request.identityAsked,
            })}
          </Fact>
          {sample ? (
            <Fact label={t("oversight.academySide.requests.detail.athletes")}>
              {t("oversight.academySide.requests.detail.athletesBody", { sample })}
            </Fact>
          ) : null}
          <Fact label={t("oversight.academySide.requests.detail.basis")}>
            {text(request.basis)}
          </Fact>
          <Fact label={t("oversight.academySide.requests.detail.long")}>
            {t("oversight.academySide.requests.detail.longBody", {
              days: request.readDays,
              authority,
            })}
          </Fact>
          {request.answerBy ? (
            <Fact label={t("oversight.academySide.requests.detail.answerBy")}>
              {date(request.answerBy)}
            </Fact>
          ) : null}
          <Fact label={t("oversight.academySide.requests.detail.why")}>
            {words.reason({
              recordKind: request.recordKind,
              scope: request.scope,
              reasonText: request.reasonText,
              reason: request.reason,
              includeIdentity: request.identityAsked,
            })}
          </Fact>
          <Fact label={t("oversight.academySide.requests.detail.askedBy")}>
            <PersonLine
              detail={`${td(`oversight.role.${request.askedBy.role}`, request.askedBy.role)}${request.askedBy.office ? `, ${text(request.askedBy.office)}` : ""} · ${date(request.receivedAt)}`}
              person={request.askedBy}
            />
          </Fact>
          {request.approvedBy && request.approvedAt ? (
            <Fact label={t("oversight.academySide.requests.detail.approvedBy")}>
              <PersonLine
                detail={`${td(`oversight.role.${request.approvedBy.role}`, request.approvedBy.role)} · ${date(request.approvedAt)}`}
                person={request.approvedBy}
              />
            </Fact>
          ) : null}
        </Facts>
        {request.question ? (
          <div className="mt-3 space-y-0.5">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Comment aria-hidden className="size-4" />
              {t("oversight.academySide.requests.detail.asked", {
                date: date(request.question.at),
              })}
            </p>
            <p className="text-sm">{request.question.text}</p>
          </div>
        ) : null}
      </Panel>

      {request.state === "waiting" || request.state === "question" ? (
        <Panel title={t("oversight.academySide.requests.answer.title")}>
          <div className="grid gap-3 md:grid-cols-3">
            {(
              [
                { id: "share", can: request.can.share, primary: true, icon: Eye },
                { id: "ask", can: request.can.ask, primary: false, icon: Comment },
                { id: "refuse", can: request.can.refuse, primary: false, icon: Xmark },
              ] as const
            ).map(({ id, can, primary, icon: Glyph }) => (
              <section
                key={id}
                className="flex flex-col gap-2 rounded-surface border border-separator p-4"
              >
                <h3 className="text-sm font-semibold">
                  {td(`oversight.academySide.requests.answer.${id}`, "")}
                </h3>
                <p className="text-sm text-muted">
                  {td(`oversight.academySide.requests.answer.${id}Body`, "", {
                    name: text(request.askedBy.name),
                    days: request.readDays,
                  })}
                </p>
                <p className="text-xs text-muted">
                  {td(`oversight.academySide.requests.answer.${id}Then`, "", {
                    name: text(request.askedBy.name),
                    days: request.readDays,
                    date: request.answerBy ? date(request.answerBy) : "",
                    authority,
                  })}
                </p>
                <Button
                  className="mt-auto self-start"
                  isDisabled={!can}
                  size="sm"
                  variant={primary ? "primary" : "secondary"}
                  onPress={() => setSheet(id)}
                >
                  <Glyph aria-hidden className="size-4" />
                  {td(`oversight.academySide.requests.answer.${id}Button`, "")}
                </Button>
              </section>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">
            {t("oversight.academySide.requests.answer.never")}
          </p>
          {side.viewer.role !== "owner" ? (
            <p className="mt-2 text-xs text-muted">
              {t("oversight.academySide.requests.answer.ownerOnly")}
            </p>
          ) : null}
        </Panel>
      ) : null}

      {request.shared ? (
        <Panel title={t("oversight.academySide.requests.shared.title")}>
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <CircleCheck aria-hidden className="size-4 text-success" />
              {t("oversight.academySide.requests.shared.line", {
                what: asked ? line(asked.title) : "",
                date: date(request.shared.at),
                time: time(request.shared.at),
                opened: request.shared.opened ? 1 : 0,
              })}
            </p>
            <p className="text-sm text-muted">
              {t("oversight.academySide.requests.shared.readable", {
                days: request.readDays,
                name: text(request.askedBy.name),
                families: n(request.families),
              })}
            </p>
            <SidePerson person={request.shared.by} />
            {request.can.withdraw ? (
              <Button size="sm" variant="secondary" onPress={() => setWithdrawing(true)}>
                {t("oversight.academySide.requests.shared.withdraw")}
              </Button>
            ) : null}
          </div>
        </Panel>
      ) : null}

      {request.refusal ? (
        <Panel title={t("oversight.academySide.requests.refused.title")}>
          <p className="text-sm">
            {request.refusal.text ??
              (request.refusal.reasonKey
                ? td(`oversight.requestRefusal.${request.refusal.reasonKey}`, "")
                : "")}
          </p>
          <p className="mt-1 text-xs text-muted">
            {t("oversight.academySide.requests.refused.when", {
              date: date(request.refusal.at),
              time: time(request.refusal.at),
            })}
          </p>
        </Panel>
      ) : null}

      {sheet === "share" ? <ShareSheet request={request} onClose={() => setSheet(null)} /> : null}
      {sheet === "refuse" ? <RefuseSheet request={request} onClose={() => setSheet(null)} /> : null}
      {sheet === "ask" ? <QuestionSheet request={request} onClose={() => setSheet(null)} /> : null}
      <OverlayConfirm
        body={t("oversight.academySide.requests.shared.withdrawBody", {
          families: n(request.families),
        })}
        confirmLabel={t("oversight.academySide.requests.shared.withdraw")}
        isOpen={withdrawing}
        isPending={withdraw.isPending}
        title={t("oversight.academySide.requests.shared.withdrawTitle", { id: request.id })}
        tone="danger"
        onCancel={() => setWithdrawing(false)}
        onConfirm={() =>
          withdraw.mutate(
            { requestId: request.id },
            {
              intentKey: withdrawKey,
              onSuccess: () => {
                setWithdrawing(false);
                notify.success(t("oversight.academySide.requests.shared.withdrawn"));
              },
              onError: () => {
                setWithdrawing(false);
                notify.error(t("oversight.state.error.title"));
              },
            },
          )
        }
      />
    </div>
  );
}

export function AcademySideRequestScreen() {
  const { requestId } = useParams<{ requestId: string }>();
  const query = useAcademyRequest(requestId ?? null);
  return (
    <div className="space-y-5">
      <QueryState query={query} rows={8}>
        {(request) => (
          <>
            <SubPageHeader fallback="/academy-side/requests" title={request.id} />
            <RequestBody request={request} />
          </>
        )}
      </QueryState>
    </div>
  );
}

/* ----------------------------------------------------------------------------- the badge */

const PLACES: readonly BadgePlace[] = ["footer", "hero", "about"];

function BadgeMock({ badge, shown }: { badge: BadgeView; shown: boolean }) {
  const { t, text } = useI18n();
  const { band } = useI18n();
  return (
    <div
      className={
        shown
          ? "flex flex-wrap items-center gap-2 rounded-surface border border-separator bg-surface px-3 py-2 text-sm"
          : "rounded-surface border border-dashed border-separator px-3 py-2 text-sm text-muted"
      }
    >
      {shown ? (
        <>
          <VerifiedMark size="lg" ring="surface" />
          <span className="font-medium">
            {t("oversight.academySide.badge.licensedBy", { name: text(badge.authority.name) })}
          </span>
          <span>{band(badge.band)}</span>
          <span className="text-muted">· {t("oversight.academySide.badge.check")}</span>
        </>
      ) : (
        t("oversight.academySide.badge.notShown")
      )}
    </div>
  );
}

function BadgeBody({ badge }: { badge: BadgeView }) {
  const { t, text, band, td } = useI18n();
  const { date } = useFmt();
  const side = useAcademySideContext();
  const save = useSaveAcademyBadge();
  // One intent per open editor (renewed by each save); the badge is saved as the editor saw it
  // (its revision): a badge another person of the academy saved meanwhile is "This changed while
  // you were editing", the choices kept.
  const intent = useIntentKey();
  const record = useAcademyBadge();
  const guard = useEditGuard({
    revision: badge.revision,
    reload: async () => (await record.refetch()).data?.revision,
    intent,
  });
  const [show, setShow] = useState(badge.settings.show);
  const [places, setPlaces] = useState<string[]>([...badge.settings.places]);
  const dirty =
    show !== badge.settings.show ||
    places.slice().sort().join() !== [...badge.settings.places].sort().join();
  const authority = side.authority.shortName;
  const rowWord = (c: BadgeView["rows"][number]["case"]) =>
    td(`oversight.academySide.badge.case.${c}`, "");
  const columns: SummaryColumn<BadgeView["rows"][number]>[] = [
    {
      id: "licence",
      header: t("oversight.academySide.badge.col.licence"),
      cell: (r) => td(`oversight.academySide.badge.licence.${r.licence}`, ""),
    },
    {
      id: "band",
      header: t("oversight.academySide.badge.col.band"),
      cell: (r) => (r.band ? band(r.band) : t("oversight.academySide.badge.noBand")),
    },
    {
      id: "then",
      header: t("oversight.academySide.badge.col.then"),
      cell: (r) => (
        <span className="block">
          <SideState
            label={
              r.shown
                ? t("oversight.academySide.badge.shown")
                : t("oversight.academySide.badge.notShownShort")
            }
            tone={r.shown ? "done" : "quiet"}
          />
          <span className="mt-1 block text-xs font-normal text-muted">{rowWord(r.case)}</span>
        </span>
      ),
    },
  ];
  return (
    <div className="space-y-5">
      {guard.notice}
      {badge.cameOff ? (
        <Notice
          kind="warning"
          title={t("oversight.academySide.badge.cameOff.title", { authority })}
        >
          {t("oversight.academySide.badge.cameOff.body", {
            now: band(badge.cameOff.now),
            date: date(badge.cameOff.on),
            was: band(badge.cameOff.was),
          })}
        </Notice>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel
          aside={<span className="text-xs text-muted">{badge.site.host}</span>}
          title={t("oversight.academySide.badge.preview.title")}
        >
          <div className="space-y-3 rounded-surface bg-surface-secondary p-4">
            <p className="text-sm font-semibold">{text(side.academy.name)}</p>
            <p className="text-sm text-muted">{t("oversight.academySide.badge.preview.hero")}</p>
            {places.includes("hero") ? <BadgeMock badge={badge} shown={badge.showing} /> : null}
            <div className="border-t border-separator pt-3">
              <p className="text-xs text-muted">{text(side.academy.name)}</p>
              {places.includes("footer") ? <BadgeMock badge={badge} shown={badge.showing} /> : null}
            </div>
            {places.includes("about") ? (
              <div className="border-t border-separator pt-3">
                <p className="text-xs text-muted">{t("oversight.academySide.badge.place.about")}</p>
                <BadgeMock badge={badge} shown={badge.showing} />
              </div>
            ) : null}
          </div>
        </Panel>
        <Panel title={t("oversight.academySide.badge.title", { authority })}>
          <div className="space-y-4">
            <Switch className="w-full" isSelected={show} onChange={setShow}>
              <Switch.Content className="flex w-full items-center justify-between gap-4">
                <span className="min-w-0">
                  <Label className="block text-sm font-medium">
                    {t("oversight.academySide.badge.show", { authority })}
                  </Label>
                  <span className="block text-xs text-muted">
                    {t("oversight.academySide.badge.showHint")}
                  </span>
                </span>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch.Content>
            </Switch>
            <CheckboxGroup isDisabled={!show} value={places} onChange={setPlaces}>
              <Label>{t("oversight.academySide.badge.where")}</Label>
              <div className="space-y-1.5">
                {PLACES.map((p) => (
                  <Checkbox key={p} value={p}>
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <Label className="text-sm">
                        {td(`oversight.academySide.badge.place.${p}`, "")}
                      </Label>
                    </Checkbox.Content>
                  </Checkbox>
                ))}
              </div>
            </CheckboxGroup>
            <section className="space-y-1 text-sm">
              <h3 className="font-semibold">{t("oversight.academySide.badge.says")}</h3>
              <p className="flex flex-wrap items-center gap-2">
                <LicenceChip status={badge.licence} />
                <span>{band(badge.band)}</span>
              </p>
              <p className="text-xs text-muted">
                {t("oversight.academySide.badge.follows", { authority })}
              </p>
              <p className="text-xs text-muted">
                {t("oversight.academySide.badge.links")} <bdi dir="ltr">{badge.linksTo}</bdi>
              </p>
              <p className="text-xs text-muted">
                {badge.showing
                  ? t("oversight.academySide.badge.when.showing")
                  : td(`oversight.academySide.badge.when.${badge.whyNot ?? "off"}`, "")}
              </p>
            </section>
            <Button
              fullWidth
              isDisabled={!dirty || guard.changed}
              isPending={save.isPending}
              size="sm"
              variant="primary"
              onPress={() =>
                save.mutate(
                  { show, places: places as BadgePlace[], ...guard.field },
                  {
                    intentKey: intent,
                    onSuccess: (saved) => {
                      guard.saved(saved.revision);
                      notify.success(t("oversight.academySide.badge.saved"));
                    },
                    onError: (error) => {
                      if (!guard.failed(error))
                        notify.error(t("oversight.academySide.badge.error"));
                    },
                  },
                )
              }
            >
              {t("oversight.academySide.badge.save")}
            </Button>
          </div>
        </Panel>
      </div>
      <Panel title={t("oversight.academySide.badge.table.title")}>
        <p className="-mt-2 mb-3 text-sm text-muted">
          {t("oversight.academySide.badge.table.hint")}
        </p>
        <SummaryTable
          caption={t("oversight.academySide.badge.table.title")}
          columns={columns}
          getRowId={(r) => r.case}
          minWidth={520}
          rows={badge.rows}
        />
        <p className="mt-2 text-xs text-muted">{t("oversight.academySide.badge.neverScore")}</p>
      </Panel>
    </div>
  );
}

export function AcademySideBadgeScreen() {
  const { t } = useI18n();
  const query = useAcademyBadge();
  const side = useAcademySideContext();
  return (
    <div className="space-y-5">
      <PageHeader
        description={t("oversight.academySide.badge.description", {
          authority: side.authority.shortName,
        })}
        title={t("oversight.academySide.nav.badge")}
      />
      <QueryState query={query} rows={8}>
        {(badge) => <BadgeBody key={JSON.stringify(badge.settings)} badge={badge} />}
      </QueryState>
    </div>
  );
}
