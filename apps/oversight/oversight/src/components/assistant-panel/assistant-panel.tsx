import type {
  AssistantAction,
  AssistantAnswer,
  AssistantAvailability,
  AssistantBlock,
  AssistantDraft,
  AssistantDraftSection,
  AssistantRecipient,
  AssistantCell,
  AssistantRowLabel,
  AssistantSource,
  AssistantSuggestion,
  EntityView,
  OversightSection,
  OversightSession,
} from "@academorix/oversight-api";
import { useEntity } from "@academorix/oversight-api/react";
import {
  CircleCheck,
  CircleQuestion,
  FilePlus,
  ListUl,
  PaperPlane,
  Pencil,
  Stop,
  Xmark,
} from "@gravity-ui/icons";
import { ChatMessage } from "@heroui-pro/react/chat-message";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { PromptInput } from "@heroui-pro/react/prompt-input";
import { PromptSuggestion } from "@heroui-pro/react/prompt-suggestion";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button, Chip } from "@heroui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { AiMark } from "@/components/ai-mark/ai-mark";
import { OfficialLine } from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { EntityLink } from "@/components/entity-link/entity-link";
import { CountedText } from "@/components/fields/fields";
import { CountValue, Loading, LoadError, RateValue, SafetyValue } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm } from "@/components/overlay/overlay";
import {
  ASSISTANT_PANEL_ID,
  useAssistantPanel,
  useSay,
  type AssistantProblem,
  type AssistantTurn,
} from "@/components/assistant/assistant";
import { useDrawers } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { IconButton } from "@/components/kit-console/icon-button";
import { useI18n, type AppKey } from "@/components/i18n/i18n";
import { phaseOf, canStop, limitLeft, writtenBlocks } from "@/functions/assistant-run.function";
import { useAlertText, useNames } from "@/functions/names.function";
import { isBuilt, locate } from "@/functions/nav.function";
import { useTick } from "@/hooks/use-tick";

/*
 * The Assistant's docked panel (design canvas, board CcAiAssist; ui.md "The Assistant's fixed
 * places"). It sits at the end side of the page and pushes the content, with no scrim, because
 * it works with the page; on a narrow screen it is a bottom sheet over the scrim. Its head says
 * what is being looked at. It leads: with no question asked it offers the questions that fit the
 * page. Answers are built from what the official's role and reach may see, already suppressed by
 * the server: each figure is printed with the privacy marks, each answer lists its sources with
 * their privacy level, a question for a child's name is refused with the way to a named record
 * request, and a draft is marked as waiting for a person. Where the authority has not agreed to
 * AI processing the panel says the Assistant is off and nothing is asked.
 */

/** The docked width (board CcAiAssist). */
const DOCKED = "(min-width: 1024px)";

/** The server's suggested questions that fit each page, in the order they are offered. */
const GENERAL = [
  "first_aid_expired",
  "licences_expiring",
  "draft_monthly_brief",
  "draft_inspection_brief",
] as const;
const FITTING: Partial<Record<OversightSection, readonly string[]>> = {
  academies: ["licences_expiring", "first_aid_expired", "athletes_by_sport"],
  map: ["licences_expiring", "athletes_by_sport", "first_aid_expired"],
  inspections: ["draft_inspection_brief", "draft_monthly_brief", "first_aid_expired"],
  safeguarding: ["safeguarding_month", "child_in_incident", "draft_monthly_brief"],
  requests: ["child_in_incident", "safeguarding_month"],
  reports: ["draft_monthly_brief", "athletes_by_sport", "safeguarding_month"],
};

/** Anything open over the page: it takes focus and Escape before the docked panel does. */
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

function useDocked(): boolean {
  const [docked, setDocked] = useState(() => window.matchMedia(DOCKED).matches);
  useEffect(() => {
    const media = window.matchMedia(DOCKED);
    const onChange = () => setDocked(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return docked;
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
    <sup className="ms-1 text-xs font-semibold text-muted" dir="ltr">
      {ids.map((id) => n(id)).join(" ")}
    </sup>
  );
}

type TableBlock = Extract<AssistantBlock, { kind: "table" }>;
type TableRow = TableBlock["rows"][number] & { id: string };

/*
 * The answer tables' cells that draw markup are components of their own, defined once here (a component
 * defined inside a screen is a new component on every render). The value cell takes its place among the
 * value columns from a small function made per render.
 */

function LabelCell({ row }: { row: TableRow }) {
  return (
    <>
      <RowLabel label={row.label} />
      <Marks ids={row.sourceIds} />
    </>
  );
}
const labelOf = (row: TableRow) => <LabelCell row={row} />;

function ValueCell({ row, index, count }: { row: TableRow; index: number; count: number }) {
  const { t } = useI18n();
  const last = index === count - 1;
  const cells = last ? row.cells.slice(index) : row.cells.slice(index, index + 1);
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
}
const valueOf = (index: number, count: number) => (row: TableRow) => (
  <ValueCell count={count} index={index} row={row} />
);

function Blocks({ blocks, caption }: { blocks: readonly AssistantBlock[]; caption: string }) {
  const { td } = useI18n();
  const say = useSay();
  const columnsOf = (block: TableBlock): SummaryColumn<TableRow>[] => {
    // A row with more cells than columns keeps its last cells together ("207 of 214").
    const valueColumns = block.columnKeys.slice(1);
    return [
      {
        id: "label",
        header: td(`oversight.assistantColumn.${block.columnKeys[0] ?? ""}`, ""),
        cell: labelOf,
      },
      ...valueColumns.map((key, i): SummaryColumn<TableRow> => ({
        id: key,
        header: td(`oversight.assistantColumn.${key}`, key),
        align: "end",
        cell: valueOf(i, valueColumns.length),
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
          <SummaryTable
            key={i}
            caption={caption}
            columns={columnsOf(block)}
            getRowId={(row) => row.id}
            minWidth={300}
            rows={block.rows.map((row, r) => ({ ...row, id: String(r) }))}
          />
        ),
      )}
    </div>
  );
}

/** Opens what a source points at: a page, or a thing's drawer. */
function useFollow() {
  const navigate = useNavigate();
  const { open } = useDrawers();
  return (link: AssistantSource["link"]) =>
    link.type === "entity" ? open(link.ref) : void navigate(link.route);
}

const reachable = (link: AssistantSource["link"]) => link.type === "entity" || isBuilt(link.route);

function Sources({ sources }: { sources: readonly AssistantSource[] }) {
  const { t } = useI18n();
  const { n, time } = useFmt();
  const say = useSay();
  const follow = useFollow();
  if (!sources.length) return null;
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs font-semibold text-muted">{t("oversight.assistant.sources")}</h3>
      <ul className="flex flex-wrap gap-1.5">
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
                className="rounded-control border border-border px-1 text-xs font-semibold"
                title={t("oversight.assistant.level", { level: s.level })}
              >
                {s.level}
              </span>
              <span>{label}</span>
            </>
          );
          return (
            <li key={s.id}>
              {reachable(s.link) ? (
                <Button
                  aria-label={t("oversight.assistant.sourceLabel", {
                    id: n(s.id),
                    level: s.level,
                    label,
                  })}
                  size="sm"
                  variant="secondary"
                  onPress={() => follow(s.link)}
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

/** The list an answer rests on: the source that is a section's own page, when this build has it. */
function listOf(sources: readonly AssistantSource[]): AssistantSource["link"] | null {
  for (const s of sources) {
    if (s.link.type !== "route") continue;
    const path = s.link.route.split("?")[0] ?? "";
    if (locate(path)?.to === path) return s.link;
  }
  return null;
}

/** The longest text of a draft the server takes. */
const DRAFT_MAX = 4000;

/** What the Assistant offers to draft under an answer or a refusal: asked as the next question. */
function Actions({ actions }: { actions: readonly AssistantAction[] | undefined }) {
  const { td } = useI18n();
  const { askAction, isAsking } = useAssistantPanel();
  if (!actions?.length) return null;
  return (
    <>
      {actions.map((action) => (
        <Button
          key={action.id}
          isDisabled={isAsking}
          size="sm"
          variant="secondary"
          onPress={() => {
            askAction(action);
            focusComposer();
          }}
        >
          <FilePlus aria-hidden className="size-4" />
          {td(`oversight.assistantAction.${action.id}`, action.id)}
        </Button>
      ))}
    </>
  );
}

/** A drafted text, section by section, each line with the sources it rests on. */
function DraftSections({ sections }: { sections: readonly AssistantDraftSection[] }) {
  const { td } = useI18n();
  const say = useSay();
  return (
    <div className="space-y-3">
      {sections.map((section) => (
        <section key={section.headingKey} className="space-y-1">
          <h4 className="text-xs font-semibold text-muted">
            {td(`oversight.assistantDraftSection.${section.headingKey}`, section.headingKey)}
          </h4>
          {section.style === "list" ? (
            <ul className="list-disc space-y-1 ps-5">
              {section.lines.map((line, i) => (
                <li key={i}>
                  {say("oversight.assistantText.", line.text, line.names)}
                  <Marks ids={line.sourceIds} />
                </li>
              ))}
            </ul>
          ) : (
            <p>
              {section.lines.map((line, i) => (
                <span key={i}>
                  {i > 0 ? " " : null}
                  {say("oversight.assistantText.", line.text, line.names)}
                  <Marks ids={line.sourceIds} />
                </span>
              ))}
            </p>
          )}
        </section>
      ))}
    </div>
  );
}

/**
 * A draft of the Assistant (board CcAiAssist): marked as not sent, its text in sections with
 * sources, and for a draft that goes to someone "Edit" and "Review and send". Sending asks
 * first, over the scrim; the person sends it, never the Assistant.
 */
function Draft({
  answer,
  caption,
}: {
  answer: Extract<AssistantAnswer, { kind: "draft" }>;
  caption: string;
}) {
  const { t, td, text } = useI18n();
  const { date, list, time } = useFmt();
  const say = useSay();
  const { sendDraft, isSending } = useAssistantPanel();
  const draft: AssistantDraft = answer.draft;
  // The official's own wording, kept while the panel is open. `null`: the draft as written.
  const [edited, setEdited] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [person, setPerson] = useState(false);

  const title = td(`oversight.assistantDraft.${draft.titleKey}`, draft.titleKey);
  const nameOf = (r: AssistantRecipient) =>
    text(r.type === "official" ? r.official.name : r.academy.name);
  const to = draft.send ? list(draft.send.recipients.map(nameOf)) : "";
  const sentAt = draft.send?.sentAt ?? null;

  // The draft as plain text, for the editor: a heading, then its lines.
  const written = () =>
    (draft.sections ?? [])
      .map((section) =>
        [
          td(`oversight.assistantDraftSection.${section.headingKey}`, section.headingKey),
          ...section.lines.map((line) => {
            const sentence = say("oversight.assistantText.", line.text, line.names);
            return section.style === "list" ? `- ${sentence}` : sentence;
          }),
        ].join("\n"),
      )
      .join("\n\n");

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          {sentAt ? (
            <StatusChip
              icon={CircleCheck}
              label={t("oversight.assistant.draft.sent", { to, time: time(sentAt) })}
              tone="success"
            />
          ) : (
            <>
              <StatusChip
                icon={FilePlus}
                label={t("oversight.assistant.draftTag")}
                tone="warning"
              />
              <span>{t("oversight.assistant.draft.notSent")}</span>
            </>
          )}
        </p>
        <h3 className="type-section-title">
          {draft.about
            ? t("oversight.assistant.draft.titleAbout", { title, academy: text(draft.about.name) })
            : title}
        </h3>
        {draft.visit ? (
          <p className="text-xs text-muted">
            {[
              `${date(draft.visit.date)} ${draft.visit.time}`,
              text(draft.visit.place),
              td(`oversight.visit.kind.${draft.visit.kind}`, draft.visit.kind),
              text(draft.visit.inspector.name),
            ].join(" · ")}
          </p>
        ) : null}
      </div>

      {editing ? (
        <div className="space-y-2">
          <CountedText
            counter={t("oversight.assistant.draft.editCounter", {
              count: (edited ?? "").length,
              max: DRAFT_MAX,
            })}
            errorMessage={person ? t("oversight.person.refused") : undefined}
            label={t("oversight.assistant.draft.editLabel")}
            max={DRAFT_MAX}
            rows={12}
            value={edited ?? ""}
            onChange={(v) => {
              setEdited(v);
              setPerson(false);
            }}
          />
          <Button
            isDisabled={!(edited ?? "").trim()}
            size="sm"
            variant="secondary"
            onPress={() => setEditing(false)}
          >
            {t("oversight.assistant.draft.editDone")}
          </Button>
        </div>
      ) : edited !== null ? (
        <p className="whitespace-pre-wrap">{edited}</p>
      ) : (
        <>
          {draft.sections ? <DraftSections sections={draft.sections} /> : null}
          <Blocks blocks={answer.blocks} caption={caption} />
        </>
      )}

      <Sources sources={answer.sources} />

      {draft.send && !sentAt ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              isDisabled={editing || isSending}
              size="sm"
              variant="secondary"
              onPress={() => {
                if (edited === null) setEdited(written());
                setEditing(true);
              }}
            >
              <Pencil aria-hidden className="size-4" />
              {t("oversight.assistant.draft.edit")}
            </Button>
            <Button
              isDisabled={editing}
              size="sm"
              variant="secondary"
              onPress={() => setConfirming(true)}
            >
              <PaperPlane aria-hidden className="size-4" />
              {t("oversight.assistant.draft.reviewSend")}
            </Button>
          </div>
          <p className="text-xs text-muted">{t("oversight.assistant.draft.goesTo", { to })}</p>
          <OverlayConfirm
            body={t("oversight.assistant.draft.confirm.body")}
            confirmLabel={t("oversight.assistant.draft.confirm.send")}
            isOpen={confirming}
            isPending={isSending}
            title={t("oversight.assistant.draft.confirm.title", { to })}
            onCancel={() => setConfirming(false)}
            onConfirm={() => {
              const draftId = draft.send?.draftId;
              if (!draftId) return;
              setPerson(false);
              void sendDraft(draftId, to, edited?.trim() || undefined).then((result) => {
                setConfirming(false);
                // The wording holds a person: back to the editor, with the refusal at its field.
                if (result === "person") {
                  setPerson(true);
                  setEditing(true);
                }
              });
            }}
          />
        </div>
      ) : !draft.send ? (
        <p className="text-xs text-muted">{t("oversight.assistant.draft.banner")}</p>
      ) : null}
    </div>
  );
}

function Answer({ answer, session }: { answer: AssistantAnswer; session: OversightSession }) {
  const { t } = useI18n();
  const say = useSay();
  const navigate = useNavigate();
  const follow = useFollow();
  const caption = t("oversight.assistant.answer");

  if (answer.kind === "unknown")
    return (
      <Notice role="status" title={t("oversight.assistant.unknown.title")}>
        {say("oversight.assistantText.", answer.text)}
      </Notice>
    );

  if (answer.kind === "refusal") {
    // A named record request starts in its sheet when the official may ask for records; the
    // server's own address is kept when it already names one (an academy filled in).
    const pointer =
      answer.pointer && session.can.requestRecords && !answer.pointer.route.includes("/new")
        ? { ...answer.pointer, route: "/requests/new" }
        : answer.pointer;
    return (
      <div className="space-y-4">
        <Notice kind="danger" role="status" title={t("oversight.assistant.refusal.title")}>
          {say("oversight.assistantText.", answer.text)}
        </Notice>
        {pointer && isBuilt(pointer.route) ? (
          <Button size="sm" variant="secondary" onPress={() => void navigate(pointer.route)}>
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
        {answer.actions?.length ? (
          <div className="flex flex-wrap gap-2">
            <Actions actions={answer.actions} />
          </div>
        ) : null}
      </div>
    );
  }

  if (answer.kind === "draft") return <Draft answer={answer} caption={caption} />;

  const list = listOf(answer.sources);
  return (
    <div className="space-y-4">
      <Blocks blocks={answer.blocks} caption={caption} />
      <Sources sources={answer.sources} />
      {list || answer.actions?.length ? (
        <div className="flex flex-wrap gap-2">
          <Actions actions={answer.actions} />
          {list ? (
            <Button size="sm" variant="secondary" onPress={() => follow(list)}>
              <ListUl aria-hidden className="size-4" />
              {t("oversight.assistant.openList")}
            </Button>
          ) : null}
        </div>
      ) : null}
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
    <div className="space-y-5">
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
          <h3 className="font-semibold">{t("oversight.assistant.off.who")}</h3>
          <OfficialLine official={availability.turnedOnBy} />
          <p className="text-xs text-muted">{t("oversight.assistant.off.whoLine")}</p>
        </section>
      ) : null}
      <section className="space-y-2 text-sm">
        <h3 className="font-semibold">{t("oversight.assistant.off.hidden")}</h3>
        <ul className="list-disc space-y-1 ps-5 text-muted">
          <li>{t("oversight.assistant.off.hidden.brief")}</li>
          <li>{t("oversight.assistant.off.hidden.explain")}</li>
          <li>{t("oversight.assistant.off.hidden.drafts")}</li>
        </ul>
      </section>
      <p className="text-sm text-muted">{t("oversight.assistant.off.rest")}</p>
    </div>
  );
}

/** What the page shows now, in words: the page, then the open drawer's thing or the reach. */
function useLookingAt(session: OversightSession): string {
  const { t, text } = useI18n();
  const names = useNames();
  const alertWords = useAlertText();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const { stack } = useDrawers();
  const top = stack[stack.length - 1] ?? null;
  const entity = useEntity(top);

  const found = locate(pathname);
  const page =
    found && !found.panel && session.can.sections.includes(found.section)
      ? t(found.labelKey)
      : t("oversight.shell.product", { authority: session.authority.shortName });

  const titleOf = (e: EntityView): string => {
    switch (e.kind) {
      case "academy":
      case "inspection":
        return text(e.academy.name);
      case "area":
      case "office":
        return text(e.name);
      case "alert":
        return alertWords({ ...e, canOpen: true, pinned: false }).title;
      default:
        return e.id;
    }
  };

  const asked = params.get("scope");
  const { reach } = session;
  const scope =
    top && entity.data
      ? titleOf(entity.data)
      : asked && names.scope(asked)
        ? names.scope(asked)
        : !reach.all && reach.officeIds.length === 1 && names.office(reach.officeIds[0] ?? "")
          ? names.office(reach.officeIds[0] ?? "")
          : t("oversight.scope.all");
  return t("oversight.assistant.lookingAt", { page, scope });
}

const PROBLEM: Record<Exclude<AssistantProblem, "length">, AppKey> = {
  person: "oversight.person.refused",
  assistant_off: "oversight.assistant.error.assistant_off",
  permission_denied: "oversight.assistant.error.permission_denied",
};

/** Where focus rests in the open panel while the conversation changes. */
function focusComposer() {
  const panel = document.getElementById(ASSISTANT_PANEL_ID);
  // On a phone the question box would raise the keyboard over the answer: Close holds focus.
  const target = window.matchMedia(DOCKED).matches
    ? panel?.querySelector<HTMLElement>("textarea")
    : panel?.querySelector<HTMLElement>("[data-assistant-close]");
  target?.focus({ preventScroll: true });
}

/** What one turn shows, by where its run stands: blocks as they arrive, Stop, a stop, a failure, a lost connection. */
function TurnBody({ turn, session }: { turn: AssistantTurn; session: OversightSession }) {
  const { t } = useI18n();
  const { stop, isStopping, askAgain, reconnect } = useAssistantPanel();
  const phase = phaseOf(turn);
  if (turn.answer && (phase === "answered" || phase === "refused"))
    return <Answer answer={turn.answer} session={session} />;
  const blocks = writtenBlocks(turn);
  const sources = turn.run?.lookingAt ?? [];
  const writing = phase === "starting" || phase === "running";
  return (
    <div aria-busy={writing} className="space-y-3">
      {blocks.length ? <Blocks blocks={blocks} caption={t("oversight.assistant.answer")} /> : null}
      {sources.length ? <Sources sources={sources} /> : null}
      {writing ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-muted" role="status">
            <AiMark className="h-3.5 w-auto motion-safe:animate-pulse" />
            {t(blocks.length ? "oversight.assistant.writing" : "oversight.assistant.thinking")}
          </p>
          {canStop(turn) ? (
            <Button
              isPending={isStopping}
              size="sm"
              variant="secondary"
              onPress={() => stop(turn.id)}
            >
              <Stop aria-hidden className="size-4" />
              {t("oversight.assistant.stop")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {turn.lost && writing ? (
        <Notice kind="warning" role="status" title={t("oversight.assistant.lost.title")}>
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span>{t("oversight.assistant.lost.body")}</span>
            <Button size="sm" variant="secondary" onPress={() => reconnect(turn.id)}>
              {t("oversight.assistant.lost.reconnect")}
            </Button>
          </span>
        </Notice>
      ) : null}
      {phase === "stopped" ? (
        <Notice role="status" title={t("oversight.assistant.stopped")}>
          {blocks.length
            ? t("oversight.assistant.stopped.kept")
            : t("oversight.assistant.stopped.nothing")}
        </Notice>
      ) : null}
      {phase === "failed" ? (
        <Notice kind="danger" role="alert" title={t("oversight.assistant.failed.title")}>
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {blocks.length
                ? t("oversight.assistant.failed.kept")
                : t("oversight.assistant.failed.body")}
            </span>
            <Button size="sm" variant="secondary" onPress={() => askAgain(turn.id)}>
              {t("oversight.assistant.failed.again")}
            </Button>
          </span>
        </Notice>
      ) : null}
    </div>
  );
}

/** The server's rate limit, counted down: nothing is asked until it ends. */
function Limited({ until }: { until: number }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const { clearLimit } = useAssistantPanel();
  const now = useTick(true);
  const left = limitLeft(until, now);
  useEffect(() => {
    if (left === 0) clearLimit();
  }, [left, clearLimit]);
  if (left === 0) return null;
  return (
    <Notice kind="warning" role="status" title={t("oversight.assistant.limited.title")}>
      {t("oversight.assistant.limited.body", { seconds: n(left) })}
    </Notice>
  );
}

function Conversation({
  availability,
  session,
}: {
  availability: AssistantAvailability;
  session: OversightSession;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const { pathname } = useLocation();
  const { turns, isAsking, problem, askSuggestion, words, limitUntil } = useAssistantPanel();
  const newest = useRef<HTMLLIElement>(null);

  // The newest question comes to the top of the panel as it is asked and as it is answered, and
  // focus never falls out of the panel when the control that asked goes away.
  const last = turns[turns.length - 1];
  const mark = last ? `${last.id}:${last.answer ? 1 : 0}:${last.run?.blocks.length ?? 0}` : "";
  useEffect(() => {
    if (!mark) return;
    // Only the panel scrolls: the page beside it stays where the official left it.
    const item = newest.current;
    const box = item?.closest<HTMLElement>("[data-assistant-scroll]");
    if (item && box)
      box.scrollTop += item.getBoundingClientRect().top - box.getBoundingClientRect().top - 16;
    if (document.activeElement === document.body) focusComposer();
  }, [mark]);

  // It leads: the questions that fit the page being looked at, never an empty box.
  const section = locate(pathname)?.section;
  const order = (section && FITTING[section]) || GENERAL;
  const asked = new Set(turns.map((turn) => turn.answer?.questionId));
  const fitting = order
    .map((id) => availability.suggestions.find((s) => s.id === id))
    .filter((s): s is AssistantSuggestion => Boolean(s) && !asked.has(s!.id))
    .slice(0, 3);

  const page = section ? t(locate(pathname)!.labelKey) : null;

  return (
    <div className="space-y-5">
      {turns.length ? (
        <ol aria-label={t("oversight.assistant.conversation")} className="space-y-5">
          {turns.map((turn) => (
            <li
              key={turn.id}
              ref={turn === last ? newest : undefined}
              className="flex flex-col gap-3"
            >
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
                  <div aria-live="polite" className="text-sm">
                    <TurnBody session={session} turn={turn} />
                  </div>
                </ChatMessage.Body>
              </ChatMessage.Assistant>
            </li>
          ))}
        </ol>
      ) : null}

      {problem ? (
        <Notice
          kind="danger"
          role="alert"
          title={
            problem === "length"
              ? t("oversight.assistant.error.length", { max: n(availability.maxLength) })
              : t(PROBLEM[problem])
          }
        />
      ) : null}

      {limitUntil !== null ? <Limited until={limitUntil} /> : null}

      {fitting.length ? (
        <PromptSuggestion className="gap-2">
          <h3 className="text-xs font-semibold text-muted">
            {page && !turns.length
              ? t("oversight.assistant.suggestionsFor", { page })
              : t("oversight.assistant.suggestions")}
          </h3>
          <PromptSuggestion.Items className="grid-cols-1!">
            {fitting.map((s) => (
              <PromptSuggestion.Item
                key={s.id}
                isDisabled={isAsking || limitUntil !== null}
                onPress={() => {
                  askSuggestion(s.id);
                  focusComposer();
                }}
              >
                <span className="flex min-w-0 items-start gap-2">
                  {s.kind === "draft" ? (
                    <FilePlus aria-hidden className="mt-1 size-4 shrink-0 text-muted" />
                  ) : (
                    <CircleQuestion aria-hidden className="mt-1 size-4 shrink-0 text-muted" />
                  )}
                  <span className="min-w-0">
                    {words(s)}
                    {s.kind === "draft" ? (
                      <span className="text-xs text-muted">
                        {" "}
                        · {t("oversight.assistant.draftTag")}
                      </span>
                    ) : null}
                  </span>
                </span>
              </PromptSuggestion.Item>
            ))}
          </PromptSuggestion.Items>
        </PromptSuggestion>
      ) : null}
    </div>
  );
}

function Composer({
  availability,
  session,
}: {
  availability: AssistantAvailability;
  session: OversightSession;
}) {
  const { t, text } = useI18n();
  const { isAsking, askText, limitUntil } = useAssistantPanel();
  const [draft, setDraft] = useState("");
  return (
    <div className="space-y-2 border-t border-separator p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <PromptInput
        className="w-full"
        status={isAsking ? "streaming" : "ready"}
        value={draft}
        onSubmit={() => {
          const question = draft.trim();
          // While the server's limit runs nothing is asked, and what was typed stays.
          if (!question || limitUntil !== null) return;
          setDraft("");
          askText(question);
        }}
        onValueChange={setDraft}
      >
        <PromptInput.Shell>
          <PromptInput.Content>
            <PromptInput.TextArea
              aria-label={t("oversight.assistant.input")}
              className="text-base sm:text-sm"
              maxLength={availability.maxLength}
              placeholder={t("oversight.assistant.subtitle", {
                authority: session.authority.shortName,
              })}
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

/** The panel's three parts: the head, the conversation that scrolls, the composer at the foot. */
function PanelParts({ session, heading }: { session: OversightSession; heading: ReactNode }) {
  const { t } = useI18n();
  const { availability, isLoading, isError, error, retry, close } = useAssistantPanel();
  const lookingAt = useLookingAt(session);
  return (
    <>
      <header className="flex items-start gap-3 border-b border-separator p-3 ps-4">
        <AiMark className="mt-1 h-5 w-auto shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {heading}
            {availability && !availability.enabled ? (
              <StatusChip
                icon={CircleQuestion}
                label={t("oversight.assistant.off.chip")}
                tone="default"
              />
            ) : null}
          </div>
          <p className="text-xs text-pretty text-muted">{lookingAt}</p>
        </div>
        <IconButton data-assistant-close="" label={t("oversight.assistant.close")} onPress={close}>
          <Xmark aria-hidden className="size-4" />
        </IconButton>
      </header>
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4"
        data-assistant-scroll=""
      >
        {isError ? (
          <LoadError error={error} onRetry={retry} />
        ) : isLoading || !availability ? (
          <Loading rows={5} />
        ) : availability.enabled ? (
          <Conversation availability={availability} session={session} />
        ) : (
          <Off availability={availability} session={session} />
        )}
      </div>
      {availability?.enabled ? <Composer availability={availability} session={session} /> : null}
    </>
  );
}

/**
 * Mounted once in the shell, beside the page. Docked from a laptop's width up; under it, a bottom
 * sheet over the scrim (ui.md "Overlays").
 */
export function AssistantPanel({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { isOpen, close } = useAssistantPanel();
  const docked = useDocked();
  const aside = useRef<HTMLElement>(null);
  const title = t("oversight.assistant.title");

  // Focus moves into the docked panel when it opens: the question box, or Close when it is off.
  // Asked again a moment later, because a menu that opened the panel hands focus back to its
  // own button as it closes.
  useEffect(() => {
    if (!isOpen || !docked) return;
    const moveIn = () => {
      const root = aside.current;
      if (!root || root.contains(document.activeElement)) return;
      if (document.querySelector(OVERLAY)) return;
      const target =
        root.querySelector<HTMLElement>("textarea") ??
        root.querySelector<HTMLElement>("[data-assistant-close]");
      target?.focus({ preventScroll: true });
    };
    const frame = requestAnimationFrame(moveIn);
    const later = window.setTimeout(moveIn, 350);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(later);
    };
  }, [isOpen, docked]);

  // Escape closes the docked panel, unless a menu, a list or a drawer is open: that one closes
  // first, and it handles its own Escape.
  useEffect(() => {
    if (!isOpen || !docked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector(OVERLAY)) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, docked, close]);

  if (!isOpen) return null;

  if (docked)
    return (
      <aside
        ref={aside}
        aria-label={title}
        className="sticky top-(--shell-top) flex h-[calc(100dvh-var(--shell-top))] w-100 shrink-0 flex-col border-s border-separator bg-background"
        id={ASSISTANT_PANEL_ID}
      >
        <PanelParts heading={<h2 className="type-section-title">{title}</h2>} session={session} />
      </aside>
    );

  return (
    <Sheet
      isOpen
      placement="bottom"
      onOpenChange={(open: boolean) => {
        if (!open) close();
      }}
    >
      {/* The app's one scrim (styles.css `overlay-scrim`), as every sheet has. */}
      <Sheet.Backdrop className="overlay-scrim" variant="opaque">
        <Sheet.Content className="overlay-panel h-[88dvh]">
          <Sheet.Dialog
            aria-label={title}
            className="flex h-full flex-col p-0 shadow-overlay"
            id={ASSISTANT_PANEL_ID}
          >
            <PanelParts
              heading={<Sheet.Heading className="type-section-title">{title}</Sheet.Heading>}
              session={session}
            />
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Sheet>
  );
}
