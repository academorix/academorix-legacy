import type {
  AcademyRef,
  Count,
  Idempotent,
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
  kind: "question" | "draft";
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
    }
  | {
      kind: "draft";
      questionId: string | null;
      /** A draft is never sent by the Assistant: a person reviews it, then sends it. */
      draft: { titleKey: string; reviewRequired: true; visibleTo: "you" };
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
    }
  /** The question matched nothing it can answer from the figures. It does not guess. */
  | { kind: "unknown"; questionId: null; text: TextRef };

export type AskAssistantInput = ({ questionId: string } | { text: string }) & Idempotent;

export interface AssistantApi {
  getAssistant(): Promise<AssistantAvailability>;
  askAssistant(input: AskAssistantInput): Promise<AssistantAnswer>;
}
