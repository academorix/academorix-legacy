import type {
  AssistantAnswer,
  AssistantAvailability,
  AssistantBlock,
  AssistantCell,
  AssistantRowLabel,
  AssistantSource,
  AssistantSuggestion,
  OversightSession,
  TextRef,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useAskAssistant, useAssistant } from "@academorix/oversight-api/react";
import { CircleQuestion, FilePlus } from "@gravity-ui/icons";
import { ChatMessage } from "@heroui-pro/react/chat-message";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { PromptInput } from "@heroui-pro/react/prompt-input";
import { Button, Chip } from "@heroui/react";
import { useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { AiMark } from "@/components/ai-mark";
import { OfficialLine } from "@/components/case-kit";
import { DataTable, type Column } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { CountValue, QueryState, RateValue, SafetyValue, ToneChip } from "@/components/kit";
import { Notice } from "@/components/notice";
import { useDrawers } from "@/lib/drawer";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { isBuilt } from "@/lib/nav";
import { notify } from "@/lib/notify";
import { useTextRef } from "@/lib/text-ref";

/*
 * The Assistant (design canvas, board CcAiAssist): suggested questions, a prompt, and answers
 * built from what the official's role and reach may see, already suppressed by the server. Each
 * figure is printed with the privacy marks, each answer lists its sources with their privacy
 * level, a question for a child's name is refused with the way to a named record request, and a
 * draft is marked as waiting for a person. Where the authority has not agreed to AI processing
 * the page says the Assistant is off and nothing is asked. The mark is the brand's AI mark.
 */

interface Turn {
  id: number;
  question: string;
  answer: AssistantAnswer | null;
}

/** A sentence of an answer, with the ids it carries turned into the authority's own names. */
function useSay() {
  const { td } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const sentence = useTextRef();
  return (prefix: string, ref: TextRef) => {
    const p = ref.params ?? {};
    const extra: Record<string, string | number> = {};
    if (typeof p.officeId === "string") extra.office = names.office(p.officeId);
    if (typeof p.sport === "string") extra.sport = td(`oversight.sport.${p.sport}`, p.sport);
    if (typeof p.athletes === "number") extra.athletes = n(p.athletes);
    return sentence(prefix, ref, extra);
  };
}

function Cell({ cell }: { cell: AssistantCell }) {
  const { n, date } = useFmt();
  const say = useSay();
  switch (cell.type) {
    case "number":
      return <>{n(cell.n)}</>;
    case "count":
      return <CountValue value={cell.count} />;
    case "rate":
      return <RateValue value={cell.rate} />;
    case "safety":
      return <SafetyValue value={cell.count} />;
    case "date":
      return <>{date(cell.date)}</>;
    default:
      return <>{say("oversight.assistantText.", cell.text)}</>;
  }
}

function RowLabel({ label }: { label: AssistantRowLabel }) {
  const { t, td, text } = useI18n();
  const names = useNames();
  const say = useSay();
  switch (label.type) {
    case "academy":
      return (
        <EntityLink entity={{ kind: "academy", id: label.academy.id }}>
          {text(label.academy.name)}
        </EntityLink>
      );
    case "office":
      return (
        <EntityLink entity={{ kind: "office", id: label.officeId }}>
          {names.office(label.officeId)}
        </EntityLink>
      );
    case "sport":
      return (
        <span>
          {label.sport
            ? td(`oversight.sport.${label.sport}`, label.sport)
            : t("oversight.assistant.moreSports")}
        </span>
      );
    default:
      return <>{say("oversight.assistantLabel.", label.text)}</>;
  }
}

/** The small numbers after a sentence or a row that say which sources it rests on. */
function Marks({ ids }: { ids: readonly number[] }) {
  const { n } = useFmt();
  if (!ids.length) return null;
  return (
    <sup className="ms-1 text-[0.7em] font-semibold text-muted" dir="ltr">
      {ids.map((id) => n(id)).join(" ")}
    </sup>
  );
}

type TableBlock = Extract<AssistantBlock, { kind: "table" }>;
type TableRow = TableBlock["rows"][number] & { id: string };

function Blocks({ blocks, caption }: { blocks: readonly AssistantBlock[]; caption: string }) {
  const { t, td } = useI18n();
  const say = useSay();
  const columnsOf = (block: TableBlock): Column<TableRow>[] => {
    // A row with more cells than columns keeps its last cells together ("207 of 214").
    const valueColumns = block.columnKeys.slice(1);
    return [
      {
        id: "label",
        header: td(`oversight.assistantColumn.${block.columnKeys[0] ?? ""}`, ""),
        cell: (row) => (
          <>
            <RowLabel label={row.label} />
            <Marks ids={row.sourceIds} />
          </>
        ),
      },
      ...valueColumns.map((key, i): Column<TableRow> => ({
        id: key,
        header: td(`oversight.assistantColumn.${key}`, key),
        align: "end",
        cell: (row) => {
          const last = i === valueColumns.length - 1;
          const cells = last ? row.cells.slice(i) : row.cells.slice(i, i + 1);
          const [first, second] = cells;
          if (!first) return null;
          if (second && first.type === "number" && second.type === "number")
            return (
              <>
                {t("oversight.assistant.of", {
                  x: first.n,
                  y: second.n,
                })}
              </>
            );
          return <Cell cell={first} />;
        },
      })),
    ];
  };
  return (
    <div className="space-y-3">
      {blocks.map((block, i) =>
        block.kind === "paragraph" ? (
          <p key={i}>
            {say("oversight.assistantText.", block.text)}
            <Marks ids={block.sourceIds} />
          </p>
        ) : (
          <DataTable
            key={i}
            caption={caption}
            columns={columnsOf(block)}
            getRowId={(row) => row.id}
            minWidth={320}
            rows={block.rows.map((row, r) => ({ ...row, id: String(r) }))}
          />
        ),
      )}
    </div>
  );
}

function Sources({ sources }: { sources: readonly AssistantSource[] }) {
  const { t } = useI18n();
  const { n, time } = useFmt();
  const say = useSay();
  const navigate = useNavigate();
  const { open } = useDrawers();
  if (!sources.length) return null;
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs font-semibold text-muted">{t("oversight.assistant.sources")}</h3>
      <ul className="flex flex-wrap gap-2">
        {sources.map((s) => {
          const name = say("oversight.assistantSource.", s.label);
          const label = s.at
            ? t("oversight.assistant.sourceAt", { label: name, time: time(s.at) })
            : name;
          const inner = (
            <>
              <span className="font-semibold" dir="ltr">
                {n(s.id)}
              </span>
              <span
                className="rounded-sm border border-border px-1 text-[0.7rem] font-semibold"
                title={t("oversight.assistant.level", { level: s.level })}
              >
                {s.level}
              </span>
              <span>{label}</span>
            </>
          );
          const link = s.link;
          const reachable = link.type === "entity" || isBuilt(link.route);
          return (
            <li key={s.id}>
              {reachable ? (
                <Button
                  aria-label={t("oversight.assistant.sourceLabel", {
                    id: n(s.id),
                    level: s.level,
                    label,
                  })}
                  size="sm"
                  variant="secondary"
                  onPress={() =>
                    link.type === "entity" ? open(link.ref) : void navigate(link.route)
                  }
                >
                  {inner}
                </Button>
              ) : (
                <Chip size="md" variant="soft">
                  <Chip.Label className="inline-flex items-center gap-1.5">{inner}</Chip.Label>
                </Chip>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Answer({ answer }: { answer: AssistantAnswer }) {
  const { t, td } = useI18n();
  const say = useSay();
  const navigate = useNavigate();
  const caption = t("oversight.assistant.answer");

  if (answer.kind === "unknown")
    return (
      <Notice role="status" title={t("oversight.assistant.unknown.title")}>
        {say("oversight.assistantText.", answer.text)}
      </Notice>
    );

  if (answer.kind === "refusal") {
    const pointer = answer.pointer;
    return (
      <div className="space-y-4">
        <Notice kind="danger" role="status" title={t("oversight.assistant.refusal.title")}>
          {say("oversight.assistantText.", answer.text)}
        </Notice>
        {pointer && isBuilt(pointer.route) ? (
          <Button size="sm" variant="primary" onPress={() => void navigate(pointer.route)}>
            {pointer.route.includes("/new")
              ? t("oversight.assistant.refusal.pointer")
              : t("oversight.assistant.refusal.pointerList")}
          </Button>
        ) : null}
        {answer.canTell ? (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">{t("oversight.assistant.refusal.canTell")}</h3>
            <Blocks blocks={answer.canTell.blocks} caption={caption} />
            <Sources sources={answer.canTell.sources} />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {answer.kind === "draft" ? (
        <div className="space-y-2">
          <Notice kind="warning" role="note" title={t("oversight.assistant.draft.banner")}>
            {t("oversight.assistant.draft.notSent")}
          </Notice>
          <h3 className="type-section-title">
            {td(`oversight.assistantDraft.${answer.draft.titleKey}`, answer.draft.titleKey)}
          </h3>
        </div>
      ) : null}
      <Blocks blocks={answer.blocks} caption={caption} />
      <Sources sources={answer.sources} />
    </div>
  );
}

function Off({
  availability,
  session,
}: {
  availability: AssistantAvailability;
  session: OversightSession;
}) {
  const { t } = useI18n();
  const authority = session.authority.shortName;
  return (
    <div className="mx-auto max-w-2xl space-y-5 rounded-lg bg-surface p-5 shadow-surface sm:p-8">
      <EmptyState>
        <EmptyState.Header>
          <EmptyState.Media variant="icon">
            <AiMark className="h-5 w-auto opacity-60" />
          </EmptyState.Media>
          <EmptyState.Title>{t("oversight.assistant.off.title", { authority })}</EmptyState.Title>
          <EmptyState.Description>
            {availability.turnedOnBy
              ? t("oversight.assistant.off.body", { authority })
              : t("oversight.assistant.off.role")}
          </EmptyState.Description>
        </EmptyState.Header>
      </EmptyState>
      {availability.turnedOnBy ? (
        <section className="space-y-2 text-sm">
          <h2 className="font-semibold">{t("oversight.assistant.off.who")}</h2>
          <OfficialLine official={availability.turnedOnBy} />
          <p className="text-xs text-muted">{t("oversight.assistant.off.whoLine")}</p>
        </section>
      ) : null}
      <section className="space-y-2 text-sm">
        <h2 className="font-semibold">{t("oversight.assistant.off.hidden")}</h2>
        <ul className="list-disc space-y-1 ps-5 text-muted">
          <li>{t("oversight.assistant.off.hidden.brief")}</li>
          <li>{t("oversight.assistant.off.hidden.answers")}</li>
          <li>{t("oversight.assistant.off.hidden.drafts")}</li>
        </ul>
      </section>
      <p className="text-sm text-muted">{t("oversight.assistant.off.rest")}</p>
    </div>
  );
}

function Panel({ availability }: { availability: AssistantAvailability }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const say = useSay();
  const ask = useAskAssistant();
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const next = useRef(1);

  const send = (question: string, input: { questionId: string } | { text: string }) => {
    if (ask.isPending) return;
    const id = next.current++;
    setProblem(null);
    setTurns((prev) => [...prev, { id, question, answer: null }]);
    ask.mutate(input, {
      onSuccess: (answer) =>
        setTurns((prev) => prev.map((turn) => (turn.id === id ? { ...turn, answer } : turn))),
      onError: (error) => {
        setTurns((prev) => prev.filter((turn) => turn.id !== id));
        if (isApiError(error, "invalid_argument"))
          setProblem(t("oversight.assistant.error.length", { max: n(availability.maxLength) }));
        else if (isApiError(error, "failed_precondition") && error.reason === "assistant_off")
          setProblem(t("oversight.assistant.error.assistant_off"));
        else if (isApiError(error, "permission_denied"))
          setProblem(t("oversight.assistant.error.permission_denied"));
        else notify.error(t("oversight.assistant.error.generic"));
      },
    });
  };

  const suggestion = (s: AssistantSuggestion): ReactNode => {
    const words = say("oversight.assistantQuestion.", { key: s.textKey, params: s.params });
    return (
      <li key={s.id}>
        <Button
          className="h-auto min-h-9 py-1.5 text-start whitespace-normal"
          isDisabled={ask.isPending}
          size="sm"
          variant="secondary"
          onPress={() => send(words, { questionId: s.id })}
        >
          {s.kind === "draft" ? (
            <FilePlus aria-hidden className="size-4 shrink-0" />
          ) : (
            <CircleQuestion aria-hidden className="size-4 shrink-0" />
          )}
          {words}
          {s.kind === "draft" ? (
            <span className="text-xs text-muted">· {t("oversight.assistant.draftTag")}</span>
          ) : null}
        </Button>
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <section aria-label={t("oversight.assistant.suggestions")} className="space-y-2">
        <h2 className="text-xs font-semibold text-muted">{t("oversight.assistant.suggestions")}</h2>
        <ul className="flex flex-wrap gap-2">{availability.suggestions.map(suggestion)}</ul>
      </section>

      {turns.length ? (
        <ol aria-label={t("oversight.assistant.conversation")} className="space-y-5">
          {turns.map((turn) => (
            <li key={turn.id} className="flex flex-col gap-4">
              <ChatMessage.User>
                <ChatMessage.Bubble>
                  <ChatMessage.Content>
                    <span className="sr-only">{t("oversight.assistant.you")}: </span>
                    {turn.question}
                  </ChatMessage.Content>
                </ChatMessage.Bubble>
              </ChatMessage.User>
              <ChatMessage.Assistant>
                <ChatMessage.Body className="min-w-0 flex-1 space-y-2">
                  <p className="flex items-center gap-2 text-xs font-semibold text-muted">
                    <AiMark className="h-3.5 w-auto" />
                    {t("oversight.assistant.title")}
                  </p>
                  <div aria-live="polite" className="text-sm">
                    {turn.answer ? (
                      <Answer answer={turn.answer} />
                    ) : (
                      <p className="text-muted" role="status">
                        {t("oversight.assistant.thinking")}
                      </p>
                    )}
                  </div>
                </ChatMessage.Body>
              </ChatMessage.Assistant>
            </li>
          ))}
        </ol>
      ) : (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">
          {t("oversight.assistant.empty")}
        </p>
      )}

      {problem ? <Notice kind="danger" role="alert" title={problem} /> : null}

      <PromptInput
        className="w-full"
        status={ask.isPending ? "streaming" : "ready"}
        value={draft}
        onSubmit={() => {
          const question = draft.trim();
          if (!question) return;
          setDraft("");
          send(question, { text: question });
        }}
        onValueChange={setDraft}
      >
        <PromptInput.Shell>
          <PromptInput.Content>
            <PromptInput.TextArea
              aria-label={t("oversight.assistant.input")}
              className="text-base sm:text-sm"
              maxLength={availability.maxLength}
              placeholder={t("oversight.assistant.placeholder")}
            />
          </PromptInput.Content>
          <PromptInput.Toolbar>
            <PromptInput.ToolbarEnd>
              <PromptInput.Send aria-label={t("oversight.assistant.send")} />
            </PromptInput.ToolbarEnd>
          </PromptInput.Toolbar>
        </PromptInput.Shell>
      </PromptInput>
      <p className="text-xs text-muted">
        {t("oversight.assistant.rules", { where: text(availability.processedIn) })}{" "}
        {t("oversight.assistant.audit")}
      </p>
    </div>
  );
}

export function AssistantScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const availability = useAssistant();
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <AiMark className="h-6 w-auto" />
        <div className="min-w-0">
          <h1 className="type-page-title">{t("oversight.assistant.title")}</h1>
          <p className="text-sm text-muted">
            {t("oversight.assistant.subtitle", { authority: session.authority.shortName })}
          </p>
        </div>
        {availability.data && !availability.data.enabled ? (
          <ToneChip
            icon={CircleQuestion}
            label={t("oversight.assistant.off.chip")}
            tone="default"
          />
        ) : null}
      </header>
      <QueryState query={availability} rows={6}>
        {(a) =>
          a.enabled ? <Panel availability={a} /> : <Off availability={a} session={session} />
        }
      </QueryState>
    </div>
  );
}
