import {
  DRAFT_AUDIENCES,
  DRAFT_BODY_MAX,
  DRAFT_CHANNELS,
  DRAFT_TITLE_MAX,
  GuidePlanWire,
  MAX_BLOCK_ITEMS,
  MAX_SERIES_POINTS,
  ShowBlocksInput,
  type BlockInput,
  type BlockRef,
  type Money,
} from "@academorix/domain";

import type { Handles, HandleRecord } from "./handles.function";
import { type Disclosure, disclosureOf } from "../../agent/functions/disclosure.function";
import { specialTerms } from "../../capabilities/functions/checks.function";
import { findPlaceholders } from "../../assistant/functions/draft-placeholders.function";

/*
 * Answer blocks, resolved on the server (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.6). The
 * model's `show_blocks` input is validated against the fixed catalogue (`ShowBlocksInput`,
 * @academorix/domain); then every number is READ from this question's tool results (`raw`, kept
 * on the server), never taken from the model, and every record handle is resolved to a record the
 * caller's tools returned. A block whose reference does not resolve, or resolves to the wrong
 * type, is dropped (and counted). The server adds a `source` block naming the tools the answer
 * used, a `sample` block first when a tool it used returned the demo engine's output (marked
 * `sample` by video-analysis; the apps show the "Sample result" notice), and a `processed_in`
 * block beside it when a tool result was processed outside Qatar (Doha) (the apps show
 * `ProcessedInNotice`). Pure.
 */

/** One record in a block: the apps build the link from `{ kind, id }` through their own routes. */
export interface AssistantBlockItemWire {
  kind: string;
  id: string;
  label: string;
  sub?: string | null;
  at?: string | null;
}

/** A next step the app runs through its own hook and screen (never a write here). */
export interface AssistantBlockActionWire {
  /** pay_invoice | open_record | studio_proposal */
  kind: string;
  /** pay_invoice (today's AssistantAction shape) */
  invoiceId?: string;
  number?: string;
  amountDue?: Money;
  /** open_record; studio_proposal (the board, kind "board") */
  record?: AssistantBlockItemWire;
  /**
   * studio_proposal (item 13): what to ask Studio AI, ≤ 500 characters. The app opens the board in
   * Coach Studio with this in the Studio AI box; the coach sends it, previews and applies there.
   */
  instruction?: string;
}

/** One step of an AI guide (guide-plan.ts `GuideStep`; flat for Encore's static types). */
export interface GuideStepWire {
  /** navigate | spotlight | wait_for_action */
  kind: string;
  route: string | null;
  anchor?: string;
  labelKey?: string;
  drawer?: string;
  tab?: string;
  text?: string;
}

/** An AI guide the app's guide player runs (plan ai-full-scope §15). */
export interface GuideWire {
  title: string;
  steps: GuideStepWire[];
}

/** A message draft the person edits and sends from the app's own composer (ACA-2434). */
export interface MessageDraftWire {
  title: string;
  body: string;
  /** guardian | athlete | coach | staff */
  audience: string[];
  /** push | email (in-app always goes) */
  channels: string[];
}

/** A resolved answer block (flat, for Encore's static types). */
export interface AssistantBlockWire {
  /**
   * kpi | trend | record_list | timeline | action | source | guide | message_draft | sample
   * (server-built, never the model's: the answer used the demo engine's output, "Sample result") |
   * processed_in (server-built: the answer used video analysis output processed in the EU or the
   * US, "Analysed on secure servers in the EU").
   */
  kind: string;
  label?: string;
  title?: string;
  value?: number;
  /** Integer minor units; clients show it with formatMoney. */
  money?: Money;
  unit?: string;
  delta?: number;
  chart?: string;
  series?: { x: string; y: number }[];
  items?: AssistantBlockItemWire[];
  action?: AssistantBlockActionWire;
  /** guide: the steps (manifest anchors and routes only, already filtered for this person). */
  guide?: GuideWire;
  /** message_draft: the draft (staff in the console only; nothing is sent from the assistant). */
  draft?: MessageDraftWire;
  /** processed_in: where the video output the answer used was processed (never Doha). */
  processedIn?: "eu" | "us";
}

/** A `guide` block from compose_guide's plan, or null when it isn't a valid plan. */
export function guideBlock(raw: unknown): AssistantBlockWire | null {
  const r = GuidePlanWire.safeParse(raw);
  return r.success ? { kind: "guide", guide: r.data as GuideWire } : null;
}

/** What else decides whether a block resolves (server flags, read per question). */
export interface ResolveOptions {
  /** `ai.studio.agent` on: a `studio_proposal` action may resolve (off: always dropped). */
  studio?: boolean;
  /**
   * A `message_draft` may resolve (ACA-2434): staff asking in the console, with `messages.drafts`
   * allowed. Off: always dropped.
   */
  drafts?: boolean;
  /**
   * The answer used the demo engine's numbers: a tool result of this question was marked (the
   * turn's `sample`, kept even when a later call to the same tool replaced that result) or an
   * earlier answer of the saved conversation was (the thread's mark). Puts the `sample` block
   * first, as a marked result in `raws` does.
   */
  sample?: boolean;
  /**
   * What this question's tool calls already disclosed (`TurnState.disclosure`): a call whose raw
   * a later call to the same tool replaced still counts for the `sample` and `processed_in` blocks.
   */
  disclosure?: Disclosure | null;
}

/**
 * A message draft's text, cleaned: no markup or control characters (line breaks kept in a body,
 * at most one blank line in a row), within its limit, and never health / safeguarding words.
 * Null when nothing usable is left.
 */
export function draftText(v: unknown, o: { max: number; lines: boolean }): string | null {
  if (typeof v !== "string") return null;
  const s = o.lines
    ? v
        .replace(/\r\n?/g, "\n")
        .replace(/[<>]|[^\P{Cc}\n]|\p{Cf}/gu, " ")
        .replace(/[^\S\n]+/g, " ")
        .replace(/ *\n */g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
    : v
        .replace(/[\p{Cc}\p{Cf}<>]/gu, " ")
        .replace(/\s+/g, " ")
        .trim();
  if (!s || s.length > o.max || specialTerms(s).length) return null;
  return s;
}

const pick = <T extends string>(all: readonly T[], v: readonly string[] | undefined): T[] =>
  all.filter((x) => v?.includes(x));

/** The longest Studio AI instruction (the proposal endpoint's own limit). */
export const STUDIO_INSTRUCTION_MAX = 500;

/**
 * A studio_proposal's instruction, cleaned: one line, no markup or control characters, at most
 * 500 characters, and never health / safeguarding words. Null when nothing usable is left.
 */
export function studioInstruction(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v
    .replace(/[\p{Cc}\p{Cf}<>]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s || s.length > STUDIO_INSTRUCTION_MAX || specialTerms(s).length) return null;
  return s;
}

export interface ResolvedBlocks {
  blocks: AssistantBlockWire[];
  /** Blocks the model asked for that did not resolve (stored with the draft's checks). */
  dropped: number;
}

/** Parse `show_blocks` input; null when it is not the catalogue. */
export function parseShowBlocks(input: unknown): BlockInput[] | null {
  const r = ShowBlocksInput.safeParse(input);
  return r.success ? r.data.blocks : null;
}

const SEGMENT = /([A-Za-z0-9_]+)|\[(\d{1,3})\]/g;

/** The value at `path` in a tool's raw result, or undefined (no eval, no prototype walk). */
export function readPath(root: unknown, path: string): unknown {
  let cur: unknown = root;
  const parts = [...path.matchAll(SEGMENT)];
  if (
    !parts.length ||
    parts
      .map((m) => m[0])
      .join("")
      .replace(/\./g, "") !== path.replace(/\./g, "")
  )
    return undefined;
  for (const m of parts) {
    if (cur === null || typeof cur !== "object") return undefined;
    const key = m[1] ?? Number(m[2]);
    if (typeof key === "number") {
      if (!Array.isArray(cur)) return undefined;
      cur = cur[key];
    } else {
      if (Array.isArray(cur) || !Object.prototype.hasOwnProperty.call(cur, key)) return undefined;
      cur = (cur as Record<string, unknown>)[key];
    }
  }
  return cur;
}

const ref = (raws: Readonly<Record<string, unknown>>, r: BlockRef): unknown =>
  Object.prototype.hasOwnProperty.call(raws, r.call) ? readPath(raws[r.call], r.path) : undefined;

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The path one level up (`a.b[2].c` → `a.b[2]`), or null at the top. */
function parentPath(path: string): string | null {
  const parts = [...path.matchAll(SEGMENT)].map((m) => m[0]);
  if (parts.length < 2) return null;
  return parts.slice(0, -1).join(".").replace(/\.\[/g, "[");
}

/**
 * A number that is part of a Money object (its `amountMinor`, or any field of an object that is
 * Money): a kpi may show money only as the whole Money, never its minor units as a plain number
 * (4500 for AED 45.00).
 */
export function partOfMoney(raws: Readonly<Record<string, unknown>>, r: BlockRef): boolean {
  const last = [...r.path.matchAll(SEGMENT)].at(-1)?.[1];
  if (last === "amountMinor" || last === "currency") return true;
  const up = parentPath(r.path);
  return up !== null && isMoney(ref(raws, { ...r, path: up }));
}

export const isMoney = (v: unknown): v is Money =>
  !!v &&
  typeof v === "object" &&
  Number.isInteger((v as Money).amountMinor) &&
  typeof (v as Money).currency === "string" &&
  /^[A-Z]{3}$/.test((v as Money).currency);

const item = (r: HandleRecord): AssistantBlockItemWire => ({
  kind: r.kind,
  id: r.id,
  label: r.label,
  ...(r.sub !== undefined ? { sub: r.sub } : {}),
  ...(r.at !== undefined ? { at: r.at } : {}),
});

const PAYABLE = new Set(["issued", "partially_paid", "overdue"]);

function series(v: unknown): { x: string; y: number }[] | null {
  if (!Array.isArray(v) || !v.length || v.length > MAX_SERIES_POINTS) return null;
  const out: { x: string; y: number }[] = [];
  for (const p of v) {
    if (!p || typeof p !== "object") return null;
    const { x, y } = p as { x?: unknown; y?: unknown };
    if (typeof x !== "string" || !isNumber(y)) return null;
    out.push({ x: x.slice(0, 40), y });
  }
  return out;
}

function timeline(v: unknown, handles: Handles): AssistantBlockItemWire[] | null {
  if (!Array.isArray(v) || !v.length) return null;
  const out: AssistantBlockItemWire[] = [];
  for (const e of v.slice(0, MAX_BLOCK_ITEMS)) {
    if (!e || typeof e !== "object") return null;
    const o = e as Record<string, unknown>;
    const at = typeof o.startsAt === "string" ? o.startsAt : typeof o.at === "string" ? o.at : null;
    const rec = handles.get(o.handle);
    const label =
      rec?.label ??
      (typeof o.title === "string" ? o.title : typeof o.label === "string" ? o.label : null);
    if (!at || !label) return null;
    out.push(rec ? { ...item(rec), at } : { kind: "event", id: "", label, at });
  }
  return out;
}

/** One block, or null when it does not resolve. */
function resolveOne(
  b: BlockInput,
  raws: Readonly<Record<string, unknown>>,
  handles: Handles,
  opts: ResolveOptions,
): AssistantBlockWire | null {
  switch (b.kind) {
    case "kpi": {
      const v = ref(raws, b.value);
      const d = b.delta ? ref(raws, b.delta) : undefined;
      if (b.delta && (!isNumber(d) || partOfMoney(raws, b.delta))) return null;
      if (isMoney(v)) return { kind: "kpi", label: b.label, money: v, unit: "money" };
      if (!isNumber(v) || b.unit === "money" || partOfMoney(raws, b.value)) return null;
      return {
        kind: "kpi",
        label: b.label,
        value: v,
        ...(b.unit ? { unit: b.unit } : {}),
        ...(isNumber(d) ? { delta: d } : {}),
      };
    }
    case "trend": {
      const s = series(ref(raws, b.series));
      return s ? { kind: "trend", label: b.label, chart: b.chart, series: s } : null;
    }
    case "record_list": {
      const items = [...new Set(b.items)]
        .map((h) => handles.get(h))
        .filter((r): r is HandleRecord => r !== null)
        .map(item);
      return items.length ? { kind: "record_list", title: b.title, items } : null;
    }
    case "timeline": {
      const items = timeline(ref(raws, b.items), handles);
      return items ? { kind: "timeline", title: b.title, items } : null;
    }
    case "action": {
      if (b.action === "pay_invoice") {
        const r = handles.get(b.record, "invoice");
        const due = r?.data?.amountDue;
        const number = r?.data?.number;
        if (!r || !isMoney(due) || due.amountMinor <= 0 || typeof number !== "string") return null;
        if (!PAYABLE.has(String(r.data?.status ?? ""))) return null;
        return {
          kind: "action",
          action: { kind: "pay_invoice", invoiceId: r.id, number, amountDue: due },
        };
      }
      if (b.action === "open_record") {
        const r = handles.get(b.record);
        return r ? { kind: "action", action: { kind: "open_record", record: item(r) } } : null;
      }
      // studio_proposal (item 13): only with `ai.studio.agent` on, only for a board the caller's
      // own `my_boards` returned in this question, with a clean instruction. The app opens the
      // editor; the editor runs the proposal on the board on screen; the coach applies there.
      if (b.action === "studio_proposal" && opts.studio) {
        const r = handles.get(b.record, "board");
        const instruction = studioInstruction(b.instruction);
        return r && instruction
          ? { kind: "action", action: { kind: "studio_proposal", record: item(r), instruction } }
          : null;
      }
      return null;
    }
    case "message_draft": {
      // ACA-2434: the text is the model's (a draft), checked like the answer; the audience and
      // channels are only suggestions the composer shows as its own fields.
      if (!opts.drafts) return null;
      const title = draftText(b.title, { max: DRAFT_TITLE_MAX, lines: false });
      const body = draftText(b.body, { max: DRAFT_BODY_MAX, lines: true });
      if (!title || !body) return null;
      // Never a gap to fill (draft-placeholders.ts): the turn loop cleaned it; any "[…]" left drops.
      if (findPlaceholders(`${title}\n${body}`).length) return null;
      const audience = pick(DRAFT_AUDIENCES, b.audience);
      const channels = b.channels ? pick(DRAFT_CHANNELS, b.channels) : [...DRAFT_CHANNELS];
      return {
        kind: "message_draft",
        draft: { title, body, audience: audience.length ? audience : ["guardian"], channels },
      };
    }
  }
}

/**
 * Resolve the model's blocks against this question's tool results and handles; add the source
 * block (the tools used, by name: the apps show each tool's localised name), and put a `sample`
 * block first when any tool result is marked a sample or `opts.sample` says the question (or its
 * conversation) used one, and a `processed_in` block next when any was processed in the EU or the
 * US (the US first), whatever blocks the model asked for. "Any" covers every call of the question:
 * the kept raws plus `opts.disclosure`, folded as each call returned.
 */
export function resolveBlocks(
  input: readonly BlockInput[] | null,
  raws: Readonly<Record<string, unknown>>,
  handles: Handles,
  toolsUsed: readonly string[],
  opts: ResolveOptions = {},
): ResolvedBlocks {
  const blocks: AssistantBlockWire[] = [];
  const { sample, processedIn } = disclosureOf(raws, opts.disclosure);
  if (opts.sample === true || sample) blocks.push({ kind: "sample" });
  if (processedIn) blocks.push({ kind: "processed_in", processedIn });
  let dropped = 0;
  for (const b of input ?? []) {
    const r = resolveOne(b, raws, handles, opts);
    if (r) blocks.push(r);
    else dropped++;
  }
  const sources = [...new Set(toolsUsed)].slice(0, MAX_BLOCK_ITEMS);
  if (sources.length)
    blocks.push({
      kind: "source",
      items: sources.map((name) => ({ kind: "tool", id: name, label: name })),
    });
  return { blocks, dropped };
}

/** The words of the blocks the model wrote (labels, titles), checked with the answer text. */
export function blockWords(input: readonly BlockInput[] | null): string {
  return (input ?? [])
    .map((b) =>
      b.kind === "message_draft"
        ? `${b.title}\n${b.body}`
        : "label" in b
          ? b.label
          : "title" in b
            ? b.title
            : "instruction" in b
              ? (b.instruction ?? "")
              : "",
    )
    .filter(Boolean)
    .join("\n");
}
