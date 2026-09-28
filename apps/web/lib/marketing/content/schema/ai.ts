/**
 * Academorix Intelligence (AI) sections. Everything here is marketed as "Coming soon": no AI
 * is live, and every surface says so. Plain serialisable data only — the mockups are coded
 * components picked by a string key.
 */
import type { IconKey } from "./icons";
import type { LinkRef, SectionBase } from "./core";

/** One labelled item in the engine diagram. */
export interface AiEngineItem {
  label: string;
  icon: IconKey;
  /** Short qualifier shown under the label, e.g. "Consented athletes only". */
  note?: string;
  /** Not in the first release (e.g. video). Rendered with a "Later" badge. */
  later?: boolean;
}

/** `aiEngine` — animated inputs → analysis → outputs diagram. */
export interface AiEngineSection extends SectionBase {
  _type: "aiEngine";
  /** Badge on the diagram, e.g. "Coming soon". */
  badge: string;
  inputsLabel: string;
  inputs: AiEngineItem[];
  analysisLabel: string;
  analysis: AiEngineItem[];
  /** The hard line shown under the analysis column, e.g. "Never a medical diagnosis". */
  guardrail: string;
  outputsLabel: string;
  outputs: AiEngineItem[];
  /** One worked, explainable example insight shown beneath the diagram. */
  example: { insight: string; basedOn: string };
  /** Honesty note, e.g. "Illustrative. Nothing here is live yet." */
  note: string;
}

export type AssistantKey = "coach" | "owner" | "athlete" | "parent" | "video";

/** `assistantShowcase` — one assistant, told in detail next to a coded mockup. */
export interface AssistantShowcaseSection extends SectionBase {
  _type: "assistantShowcase";
  /** Which coded mockup to show. */
  assistant: AssistantKey;
  /** Assistant name, e.g. "Coach assistant". */
  name: string;
  /** Who it is for, e.g. "For coaches". */
  audience: string;
  /** "Coming soon" or "Later". */
  badge: string;
  summary: string;
  capabilities: { title: string; body: string; icon: IconKey }[];
  /** Guardrails specific to this assistant. */
  guardrails?: string[];
  /** Which side the mockup sits on at desktop widths. */
  mockupSide?: "start" | "end";
  /** Caption under the mockup, e.g. "Illustrative preview. First names only, example data." */
  caption: string;
}

/** `aiPrinciples` — the commitments that hold before anything ships. */
export interface AiPrinciplesSection extends SectionBase {
  _type: "aiPrinciples";
  items: { title: string; body: string; icon: IconKey }[];
}

/** `aiWaitlist` — "Join the waitlist" form. Form UI only; nothing is submitted anywhere. */
export interface AiWaitlistSection extends SectionBase {
  _type: "aiWaitlist";
  title: string;
  body: string;
  /** Points shown beside the form. */
  points: string[];
  roles: { id: string; label: string }[];
  assistants: { id: string; label: string }[];
  consentLabel: string;
  submitLabel: string;
}

/** `aiTeaser` — compact home-page teaser that links to `/ai`. */
export interface AiTeaserSection extends SectionBase {
  _type: "aiTeaser";
  /** Badge, e.g. "New". */
  badge: string;
  /** Status word beside the badge, e.g. "Coming soon". */
  status: string;
  title: string;
  /** One-line engine summary. */
  summary: string;
  assistants: { name: string; line: string; icon: IconKey }[];
  link: LinkRef;
}

export type AiSection =
  | AiEngineSection
  | AssistantShowcaseSection
  | AiPrinciplesSection
  | AiWaitlistSection
  | AiTeaserSection;
