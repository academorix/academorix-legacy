import {
  isApiError,
  type OperatorAssistantAnswer,
  type OperatorAssistSuggestion,
} from "@academorix/api";
import {
  useMarkAcademyLive,
  useOperatorAssistant,
  useOperatorTenantAction,
  useOperatorTenants,
  useSetAcademySuspended,
  useSupportSession,
} from "@academorix/api/react";
import { ACADEMY_PLANS, isAcademyPlanId } from "@academorix/domain";
import {
  Button,
  Card,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
  toast,
} from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { AiAction } from "@/components/ai-action/ai-action";
import { AiMark } from "@/components/ai-mark/ai-mark";
import { Picker } from "@/components/picker/picker";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import {
  callFor,
  cardProblems,
  DAYS_MAX,
  DAYS_MIN,
  initialEdits,
  isDanger,
  lastTurn,
  needsReason,
  NOTE_MAX,
  QUESTION_MAX,
  REASON_MAX,
  visibleCards,
  type CardEdits,
} from "@/functions/assistant.function";
import { useI18n } from "@/components/i18n/i18n";
import { ActionError, PageHeader, Section, StatusNote } from "@/components/ui";

/*
 * The Ops assistant (R1-108b, ACA-1048). The operator chooses an academy (optional) and asks in
 * words; Academorix AI answers a short reply and at most three suggested actions. Each suggestion
 * is a confirm card (ui.md "Approval": the title and lines, Confirm and Dismiss): the operator
 * reviews and edits the AI's draft reason (and the days or the note), then confirms. Only that
 * press runs anything, through the action's own hook and endpoint — the same as the academy page,
 * so the server checks the roster capability, the reason and a fresh second factor (the step-up
 * dialog opens when it asks) and audits it. The assistant has no authority of its own: it is only
 * offered what the operator's roster allows, and every suggestion targets the chosen academy.
 * Nothing here is kept: the question, the answer and the cards live in this page's state only.
 *
 * ACA-2446: a short conversation. After an answer the next question is a follow-up that sends the
 * last question and reply back as context (Start over, or another academy, ends it). A confirmed
 * card goes with `origin: "assistant"`, so the trail and the audit log mark it "AI suggested".
 */

type CardState = { status: "open" } | { status: "dismissed" } | { status: "done" };

export function AssistantScreen() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const [academyId, setAcademyId] = useState<string | null>(params.get("academy"));
  const [question, setQuestion] = useState("");
  const ask = useOperatorAssistant();
  const tenants = useOperatorTenants();
  const caps = useSupportSession().data?.capabilities ?? [];
  const [cards, setCards] = useState<Record<string, CardState>>({});
  // The last answer and the question it answered: shown, and kept for a follow-up (ACA-2446).
  const [last, setLast] = useState<{ asked: string; answer: OperatorAssistantAnswer } | null>(null);

  const options = useMemo(
    () =>
      (tenants.data ?? []).map((a) => ({
        id: a.id,
        label: a.name,
        textValue: a.slug ?? undefined,
      })),
    [tenants.data],
  );
  const q = question.trim();
  const answer = last?.answer ?? null;
  const turn = last ? lastTurn(last.asked, last.answer.reply) : null;
  const send = () => {
    if (!q || q.length > QUESTION_MAX) return;
    ask.mutate(
      { question: q, ...(academyId ? { academyId } : {}), ...(turn ? { previous: turn } : {}) },
      {
        onSuccess: (data) => {
          setCards({});
          setLast({ asked: q, answer: data });
          setQuestion("");
        },
      },
    );
  };
  // A new conversation: the last answer, its cards and the kept turn go.
  const startOver = () => {
    ask.reset();
    setLast(null);
    setCards({});
  };
  // Hide a card the operator may no longer use (the server filtered already; this is presentation).
  const suggestions = answer ? visibleCards(answer.suggestions, caps) : [];
  const off = ask.isError && isApiError(ask.error, "not_found");

  return (
    <div className="space-y-6">
      <PageHeader description={t("ops.ai.assistant.desc")} title={t("ops.ai.assistant.title")} />
      <StatusNote
        body={t("ops.ai.assistant.ruleBody")}
        icon={<AiMark height={16} width={16} />}
        title={t("ops.ai.assistant.ruleTitle")}
      />
      <Section title={t("ops.ai.assistant.askTitle")}>
        <div className="space-y-4">
          <Picker
            description={t("ops.ai.assistant.academyHint")}
            isDisabled={tenants.isPending}
            label={t("ops.ai.assistant.academy")}
            options={options}
            value={academyId}
            onChange={(id) => {
              setAcademyId(id);
              // The cards and the kept turn were about the other academy.
              if (id !== academyId) startOver();
            }}
          />
          {turn ? (
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="line-clamp-2 text-sm" dir="auto">
                  {t("ops.ai.assistant.followUpTo", { question: turn.question })}
                </p>
                <p className="text-xs text-muted">{t("ops.ai.assistant.followUpHint")}</p>
              </div>
              <Button
                aria-label={t("ops.ai.assistant.startOverLabel")}
                isDisabled={ask.isPending}
                size="sm"
                variant="tertiary"
                onPress={startOver}
              >
                {t("ops.ai.assistant.startOver")}
              </Button>
            </div>
          ) : null}
          <TextField
            className="w-full"
            isInvalid={q.length > QUESTION_MAX}
            isRequired
            name="question"
            value={question}
            onChange={setQuestion}
          >
            <Label>{turn ? t("ops.ai.assistant.followUp") : t("ops.ai.assistant.question")}</Label>
            <TextArea
              className="w-full"
              dir="auto"
              maxLength={QUESTION_MAX}
              placeholder={t("ops.ai.assistant.placeholder")}
              rows={3}
            />
            <Description>{t("ops.ai.assistant.questionHint")}</Description>
            <FieldError>{t("ops.ai.assistant.questionTooLong")}</FieldError>
          </TextField>
          <div className="flex flex-wrap items-center gap-3">
            <AiAction
              action={turn ? t("ops.ai.assistant.askFollowUp") : t("ops.ai.assistant.ask")}
              isDisabled={!q}
              isPending={ask.isPending}
              onPress={send}
            />
            {ask.isPending ? (
              <p aria-live="polite" className="text-sm text-muted" role="status">
                {t("ops.ai.assistant.thinking")}
              </p>
            ) : null}
          </div>
          {off ? (
            <StatusNote
              body={t("ops.ai.assistant.offBody")}
              status="warning"
              title={t("ops.ai.assistant.offTitle")}
            />
          ) : (
            <ActionError error={ask.error} />
          )}
        </div>
      </Section>

      {answer ? (
        <Section title={t("ops.ai.assistant.answerTitle")}>
          <div aria-live="polite" className="space-y-4" data-testid="ops-assistant-answer">
            {last ? (
              <p className="line-clamp-3 text-sm text-muted" dir="auto">
                {t("ops.ai.assistant.youAsked", { question: last.asked })}
              </p>
            ) : null}
            {answer.reply ? (
              <p className="whitespace-pre-wrap text-sm" dir="auto">
                {answer.reply}
              </p>
            ) : null}
            <p className="flex items-center gap-2 text-xs text-muted">
              <AiMark height={12} width={12} />
              {t("ops.ai.assistant.draftLabel")}
            </p>
            {suggestions.length === 0 ? (
              <p className="text-sm text-muted">
                {answer.academy
                  ? t("ops.ai.assistant.noAction")
                  : t("ops.ai.assistant.noActionNoAcademy")}
              </p>
            ) : (
              <ul className="grid gap-4 md:grid-cols-2" aria-label={t("ops.ai.assistant.cards")}>
                {suggestions.map((s, i) => {
                  const key = `${s.kind}:${i}`;
                  const state = cards[key] ?? { status: "open" };
                  if (state.status === "dismissed") return null;
                  return (
                    <li key={key}>
                      <ConfirmCard
                        academyName={answer.academy?.name ?? ""}
                        done={state.status === "done"}
                        suggestion={s}
                        onDismiss={() =>
                          setCards((c) => ({ ...c, [key]: { status: "dismissed" } }))
                        }
                        onDone={() => setCards((c) => ({ ...c, [key]: { status: "done" } }))}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
            {answer.dropped > 0 ? (
              <p className="text-xs text-muted">
                {t("ops.ai.assistant.dropped", { count: answer.dropped })}
              </p>
            ) : null}
          </div>
        </Section>
      ) : null}
    </div>
  );
}

/**
 * One suggested action: what it does, to which academy, the AI's draft reason to review, then
 * Confirm (the only thing that runs it) and Dismiss. A failure stays under the card and in a toast.
 */
function ConfirmCard({
  suggestion: s,
  academyName,
  done,
  onDone,
  onDismiss,
}: {
  suggestion: OperatorAssistSuggestion;
  academyName: string;
  done: boolean;
  onDone: () => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const act = useOperatorTenantAction();
  const suspend = useSetAcademySuspended();
  const live = useMarkAcademyLive();
  const [edits, setEdits] = useState<CardEdits>(() => initialEdits(s));
  const [tried, setTried] = useState(false);
  const problems = cardProblems(s, edits);
  const pending = act.isPending || suspend.isPending || live.isPending;
  const error = act.error ?? suspend.error ?? live.error;
  const danger = isDanger(s.kind);
  const set = (patch: Partial<CardEdits>) => setEdits((e) => ({ ...e, ...patch }));

  const onError = (e: unknown) =>
    toast.danger(t("ops.state.error"), {
      description: e instanceof Error ? e.message : undefined,
    });
  const onSuccess = () => {
    toast.success(t("ops.ai.assistant.doneToast", { name: academyName }));
    onDone();
  };
  const confirm = () => {
    setTried(true);
    const call = callFor(s, edits);
    if (!call) return;
    if (call.hook === "tenant") act.mutate(call.input, { onSuccess, onError });
    else if (call.hook === "suspend") suspend.mutate(call.input, { onSuccess, onError });
    else live.mutate(call.input, { onSuccess, onError });
  };

  const plan = isAcademyPlanId(s.plan) ? ACADEMY_PLANS[s.plan].name : (s.plan ?? "");
  return (
    <Card className="h-full" data-testid={`ops-assistant-card-${s.kind}`}>
      <Card.Header className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Card.Title>
            {t(`ops.ai.assistant.kind.${s.kind}`, { days: s.days ?? 0, plan })}
          </Card.Title>
          {done ? (
            <ToneChip label={t("ops.ai.assistant.done")} tone="success" />
          ) : (
            <ToneChip label={t("ops.ai.assistant.needsConfirm")} tone="warning" />
          )}
        </div>
        <Card.Description>
          {t("ops.ai.assistant.forAcademy")}{" "}
          <Link
            className="font-medium text-foreground hover:underline"
            to={`/tenants/${s.academyId}`}
          >
            {academyName}
          </Link>
        </Card.Description>
      </Card.Header>
      <Card.Content className="space-y-3">
        <p className="text-sm text-muted">{t(`ops.ai.assistant.effect.${s.kind}`)}</p>
        {done ? null : (
          <p className="flex items-center gap-2 text-xs text-muted">
            <AiMark height={12} width={12} />
            {t("ops.ai.assistant.trailMark")}
          </p>
        )}
        {done ? null : (
          <>
            {s.kind === "trial" ? (
              <TextField
                isInvalid={tried && problems.includes("days")}
                isRequired
                name="days"
                type="number"
                value={edits.days}
                onChange={(days) => set({ days })}
              >
                <Label>{t("ops.detail.days")}</Label>
                <Input inputMode="numeric" max={DAYS_MAX} min={DAYS_MIN} />
                <FieldError>{t("ops.detail.daysInvalid")}</FieldError>
              </TextField>
            ) : null}
            {s.kind === "note" ? (
              <TextField
                className="w-full"
                isInvalid={tried && problems.includes("note")}
                isRequired
                name="note"
                value={edits.note}
                onChange={(note) => set({ note })}
              >
                <Label>{t("ops.detail.note")}</Label>
                <TextArea className="w-full" dir="auto" maxLength={NOTE_MAX} rows={3} />
                <FieldError>{t("ops.ai.assistant.noteInvalid")}</FieldError>
              </TextField>
            ) : null}
            {needsReason(s.kind) ? (
              <TextField
                className="w-full"
                isInvalid={tried && problems.includes("reason")}
                isRequired
                name="reason"
                value={edits.reason}
                onChange={(reason) => set({ reason })}
              >
                <Label>{t("ops.tenants.reason")}</Label>
                <TextArea className="w-full" dir="auto" maxLength={REASON_MAX} rows={3} />
                <Description>{t("ops.ai.assistant.reasonHint")}</Description>
                <FieldError>{t("ops.detail.reasonShort")}</FieldError>
              </TextField>
            ) : null}
            <ActionError error={error} />
          </>
        )}
      </Card.Content>
      {done ? null : (
        <Card.Footer className="flex flex-wrap justify-end gap-2">
          <Button
            aria-label={t("ops.ai.assistant.dismissLabel", { name: academyName })}
            isDisabled={pending}
            variant="tertiary"
            onPress={onDismiss}
          >
            {t("ops.ai.assistant.dismiss")}
          </Button>
          <Button
            aria-label={t("ops.ai.assistant.confirmLabel", { name: academyName })}
            isPending={pending}
            variant={danger ? "danger" : "primary"}
            onPress={confirm}
          >
            {t("ops.ai.assistant.confirm")}
          </Button>
        </Card.Footer>
      )}
    </Card>
  );
}
