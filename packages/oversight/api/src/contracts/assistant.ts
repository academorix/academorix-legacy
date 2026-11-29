import type {
  AcademyRef,
  Count,
  Idempotent,
  InspectionKind,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  Rate,
  SportKey,
  TextRef,
} from "./common";
import type { EntityRef } from "./entities";
import type { SafetyCount } from "./overview";

/*
 * ASSISTANT domain. The Assistant answers only from what the official's role and reach may see,
 * already suppressed; every number carries its source and its privacy level; it never gives a
 * child's name (asked for one it says no and points to a named record request); it never makes
 * an enforcement decision; and what it writes is a draft a person reviews and sends.
 *
 * It is on only where the authority has agreed in writing to where AI may process its figures
 * (`profile.assistant.enabled`). Where it is off, nothing is sent to any AI service.
 */

export interface AssistantSuggestion {
  id: string;
  /** `OVERSIGHT_TEXT_KEYS.assistantQuestion` */
  textKey: string;
  params?: Readonly<Record<string, string | number>>;
  /** Values of the sentence that are names (an academy, an official), in every language held. */
  names?: Readonly<Record<string, LocalizedText>>;
  kind: "question" | "draft";
}

/**
 * Something the Assistant offers to draft under an answer or a refusal. Pressing it asks
 * `askAssistant({ questionId: id })`; the answer is a draft. It never does anything by itself.
 */
export interface AssistantAction {
  /** `OVERSIGHT_TEXT_KEYS.assistantAction`: the id to ask, and the key of its words. */
  id: string;
  kind: "draft";
}

/** One line of a drafted text, with the sources it rests on. */
export interface AssistantDraftLine {
  /** `OVERSIGHT_TEXT_KEYS.assistantText` */
  text: TextRef;
  /** Values of the sentence that are names, in every language held. */
  names?: Readonly<Record<string, LocalizedText>>;
  sourceIds: readonly number[];
}

export interface AssistantDraftSection {
  /** `OVERSIGHT_TEXT_KEYS.assistantDraftSection` */
  headingKey: string;
  /** `sentences` run on as one paragraph; `list` is one line per item. */
  style: "sentences" | "list";
  lines: readonly AssistantDraftLine[];
}

/** Who a draft goes to once a person sends it. Adults and organisations only. */
export type AssistantRecipient =
  | { type: "official"; official: OfficialRef }
  | { type: "academy"; academy: AcademyRef };

/** A draft is never sent by the Assistant: a person reviews it, then sends it. */
export interface AssistantDraft {
  /** `OVERSIGHT_TEXT_KEYS.assistantDraft` */
  titleKey: string;
  reviewRequired: true;
  visibleTo: "you";
  /** The academy the draft is about, said beside its title. */
  about?: AcademyRef;
  /** For the brief of a visit: the visit it prepares. */
  visit?: {
    inspectionId: string;
    date: IsoDate;
    time: string;
    place: LocalizedText;
    kind: InspectionKind;
    inspector: OfficialRef;
  };
  /** The drafted text, in sections. A draft without sections is its answer's `blocks`. */
  sections?: readonly AssistantDraftSection[];
  /**
   * Present on a draft that can go to someone: the id `sendAssistantDraft` takes, who it goes
   * to, and when this official sent it (`null` while it waits).
   */
  send?: { draftId: string; recipients: readonly AssistantRecipient[]; sentAt: IsoDateTime | null };
}

export interface AssistantAvailability {
  enabled: boolean;
  /** Where AI processing happens, in the authority's words. */
  processedIn: LocalizedText;
  /** When off: who can turn it on, once the written agreement is on file. */
  turnedOnBy: OfficialRef | null;
  suggestions: readonly AssistantSuggestion[];
  /** Free questions are 1 to this many characters. */
  maxLength: number;
}

/** A value in an answer's table. Figures about children keep their privacy types. */
export type AssistantCell =
  | { type: "number"; n: number }
  | { type: "count"; count: Count }
  | { type: "rate"; rate: Rate }
  | { type: "safety"; count: SafetyCount }
  | { type: "date"; date: IsoDate }
  | { type: "text"; text: TextRef };

export type AssistantRowLabel =
  | { type: "academy"; academy: AcademyRef }
  | { type: "office"; officeId: string }
  /** `null` is the row of every other sport together. */
  | { type: "sport"; sport: SportKey | null }
  | { type: "text"; text: TextRef };

export type AssistantBlock =
  | { kind: "paragraph"; text: TextRef; sourceIds: readonly number[] }
  | {
      kind: "table";
      /** `OVERSIGHT_TEXT_KEYS.assistantColumn` */
      columnKeys: readonly string[];
      rows: readonly {
        label: AssistantRowLabel;
        cells: readonly AssistantCell[];
        sourceIds: readonly number[];
      }[];
    };

/** Where a figure of an answer comes from. */
export interface AssistantSource {
  id: number;
  label: TextRef;
  /** The privacy level of what it holds. An answer never has a level D source. */
  level: "A" | "B" | "C";
  at?: IsoDateTime;
  link: { type: "route"; route: string } | { type: "entity"; ref: EntityRef };
}

export type AssistantRefusalReason =
  /** A child's name or a named record was asked for. */
  | "child_name"
  /** The question is about a place or an academy outside the official's reach. */
  | "outside_reach"
  /** The question is about figures the official's role does not include. */
  | "outside_role"
  /** A decision only officials make ("should we fine them?"). */
  | "enforcement_decision";

export type AssistantAnswer =
  | {
      kind: "answer";
      questionId: string | null;
      blocks: readonly AssistantBlock[];
      sources: readonly AssistantSource[];
      /** What it offers to draft from this answer. */
      actions?: readonly AssistantAction[];
    }
  | {
      kind: "draft";
      questionId: string | null;
      draft: AssistantDraft;
      blocks: readonly AssistantBlock[];
      sources: readonly AssistantSource[];
    }
  | {
      kind: "refusal";
      questionId: string | null;
      reason: AssistantRefusalReason;
      text: TextRef;
      /** For `child_name`: where the named record request starts. */
      pointer?: { type: "named_record_request"; route: string };
      /** What it may still say on the subject. */
      canTell?: { blocks: readonly AssistantBlock[]; sources: readonly AssistantSource[] };
      /** For `enforcement_decision`: the facts it can set out, as a draft the official asks for. */
      actions?: readonly AssistantAction[];
    }
  /** The question matched nothing it can answer from the figures. It does not guess. */
  | { kind: "unknown"; questionId: null; text: TextRef };

export type AskAssistantInput = ({ questionId: string } | { text: string }) & Idempotent;

export interface SendAssistantDraftInput extends Idempotent {
  /** `AssistantDraft.send.draftId` of a draft this official was given. */
  draftId: string;
  /** The text as the official edited it, 1 to 4,000 characters. Absent: the draft as written. */
  text?: string;
}

export interface SendAssistantDraftResult {
  draftId: string;
  recipients: readonly AssistantRecipient[];
  sentAt: IsoDateTime;
}

/** Where the official asked from: the page (and its record) the Assistant is looking at. */
export interface AssistantContext {
  /** The app route, `/academies/aca_x` (1 to 200 characters, starting with `/`; no query, no person). */
  route?: string;
  entity?: EntityRef;
}

export type AssistantQuestion = { questionId: string } | { text: string };

export interface StartAssistantRunInput extends Idempotent {
  question: AssistantQuestion;
  /** What the official is looking at; echoed as `lookingAt` context. Optional. */
  context?: AssistantContext;
}

/**
 * `running` (writing, poll it), `answered` (the whole answer is in), `refused` (the Assistant
 * does not answer this: a child's name, outside reach, a decision only officials make), `stopped`
 * (the official pressed Stop: what was written stays, nothing more comes) or `failed` (the
 * provider could not be reached; ask again).
 */
export type AssistantRunState = "running" | "answered" | "refused" | "stopped" | "failed";

/**
 * A question being answered. The answer arrives block by block (a table arrives whole) and the
 * sources of the figures it has written so far are the `Looking at` list. The wording is catalogue
 * keys, as everywhere: a screen shows each block as it arrives.
 */
export interface AssistantRun {
  runId: string;
  state: AssistantRunState;
  startedAt: IsoDateTime;
  /** The context the run was started with. */
  context?: AssistantContext;
  /** Blocks written so far, in order; every block once `answered`. */
  blocks: readonly AssistantBlock[];
  /** The sources of what is written so far (citations, each with its privacy level). */
  lookingAt: readonly AssistantSource[];
  /** Present once `answered` or `refused`: the whole answer, as `askAssistant` answers it. */
  answer?: AssistantAnswer;
  /** Present once `answered` with a draft that can go to someone (`sendAssistantDraft`). */
  draftRef?: { draftId: string };
  /** For `failed`. */
  failed?: { reason: "provider_unavailable" };
  /** While `running`: seconds to wait before asking again (a poll hint). */
  retryAfterSeconds?: number;
}

export interface AssistantApi {
  getAssistant(): Promise<AssistantAvailability>;
  /**
   * Starts answering a question. The same screening as `askAssistant` applies at the start:
   * words that hold a person are `invalid_argument` (`person_in_text`); a child's name, a place
   * outside reach or a decision are not errors but a run that is `refused`. `resource_exhausted`
   * (with `retryAfterSeconds`) past six runs a minute. `failed_precondition` `assistant_off`.
   */
  startAssistantRun(input: StartAssistantRunInput): Promise<{ runId: string }>;
  /** The run as it stands; poll while `running` by `retryAfterSeconds`. `not_found` for another official's run. */
  getAssistantRun(query: { runId: string }): Promise<AssistantRun>;
  /**
   * Stops a run: what is written stays and nothing more comes. A run already finished is answered
   * as it is. Replaces an abort of `askAssistant`.
   */
  stopAssistantRun(input: { runId: string } & Idempotent): Promise<AssistantRun>;
  /**
   * One answer, no streaming and no Stop.
   *
   * @deprecated Use `startAssistantRun`.
   */
  askAssistant(input: AskAssistantInput): Promise<AssistantAnswer>;
  /**
   * The official sends a draft the Assistant wrote: the person sends it, never the Assistant.
   * The server works the draft out again inside the official's role and reach, so a draft they
   * could not be given is `not_found`. Sending twice answers the first sending.
   */
  sendAssistantDraft(input: SendAssistantDraftInput): Promise<SendAssistantDraftResult>;
}
