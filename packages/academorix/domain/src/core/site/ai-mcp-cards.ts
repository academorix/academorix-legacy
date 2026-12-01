import { ID_PREFIX } from "../ids";

/*
 * Cards inside outside assistants (MCP Apps, ACA-2727; Stackra ADR 0348 decision 2). Pure.
 *
 * A tool that opts in names a `ui://academorix/<kind>` resource in its listing; Claude, ChatGPT and
 * the other MCP Apps hosts then draw the tool's answer as a card in a sandboxed frame. The card
 * is one of four single-file bundles the console builds from the Stackra UI parts (KPIs, a table,
 * a bar chart, an approval preview; `apps/academorix/console/src/styles/mcp-apps`), served by the assistant's MCP
 * server (`services/academorix/assistant/src/modules/ai_consent/functions/mcp/apps`). The bundle holds no data and fetches nothing: it
 * draws only the card model the server attaches to that one tool result (`_meta`, key
 * `MCP_CARD_RESULT_META`), which this file builds.
 *
 * The card model is a projection of what the tool itself returned, never more:
 *
 *   - every figure, text and date in it is read from the tool's own result (structuredContent, or
 *     the preview text a write answered); `cardDataWithin` proves it and the tests run it on every
 *     card;
 *   - no record id: a value that is an Academorix id (`<prefix>_…`, the prefixes of ids.ts) is
 *     dropped, and an id inside a line of text is cut to "…" (`withoutRecordIds`). Records are
 *     named by the handles the tool already gave the model, and the card shows none of them;
 *   - words are catalogue keys (`ai.mcpCard.*`), translated in the card from the host's locale;
 *   - a write's card is a preview only: what will run, and that the person approves it in
 *     Academorix. It never carries an approve control and nothing in the card can approve.
 */

/** The MIME type of an MCP Apps view (MCP Apps extension `io.modelcontextprotocol/ui`). */
export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";
/** The MCP Apps protocol version the cards speak to their host. */
export const MCP_APPS_PROTOCOL_VERSION = "2026-01-26";
/** The extension's id, as hosts advertise it. */
export const MCP_APPS_EXTENSION = "io.modelcontextprotocol/ui";

export const MCP_CARD_KINDS = ["kpis", "table", "chart", "approval"] as const;
export type McpCardKind = (typeof MCP_CARD_KINDS)[number];

/** The resource each card is served at. */
export const MCP_CARD_URI: Readonly<Record<McpCardKind, string>> = {
  kpis: "ui://academorix/kpis",
  table: "ui://academorix/table",
  chart: "ui://academorix/chart",
  approval: "ui://academorix/approval",
};

export const isMcpCardKind = (v: unknown): v is McpCardKind =>
  typeof v === "string" && MCP_CARD_KINDS.some((k) => k === v);

/** The card kind a resource URI names, or null for any other URI. */
export function mcpCardKindOfUri(uri: unknown): McpCardKind | null {
  if (typeof uri !== "string") return null;
  return MCP_CARD_KINDS.find((k) => MCP_CARD_URI[k] === uri) ?? null;
}

/** The key of the card model in a tool result's `_meta` (hosts pass `_meta` to the view only). */
export const MCP_CARD_RESULT_META = "io.academorix/card";

/** At most this many table rows and chart bars in one card (tool pages are 50 rows already). */
export const MCP_CARD_MAX_ROWS = 50;
export const MCP_CARD_MAX_POINTS = 30;
/** At most this many lines in an approval preview. */
export const MCP_CARD_MAX_LINES = 12;
const MAX_TEXT = 200;

/** Read tools that opt into a card, and which. Every write tool shows the approval preview. */
export const MCP_CARD_TOOLS = {
  academy_trends: "kpis",
  venue_occupancy: "chart",
  overdue_invoices: "table",
  unusual_invoices: "table",
  my_schedule: "table",
  child_balances: "table",
  explain_charges: "table",
} as const satisfies Readonly<Record<string, Exclude<McpCardKind, "approval">>>;

export type McpCardTool = keyof typeof MCP_CARD_TOOLS;

const isCardTool = (name: string): name is McpCardTool => Object.hasOwn(MCP_CARD_TOOLS, name);

/** Which card a tool shows: its read card, the approval preview for any write, or none. */
export function mcpCardKindFor(tool: string, kind: "read" | "write"): McpCardKind | null {
  if (kind === "write") return "approval";
  return isCardTool(tool) ? MCP_CARD_TOOLS[tool] : null;
}

/** The words a card shows for a figure or a column (`ai.mcpCard.label.<key>`). */
export const MCP_CARD_LABELS = [
  "attendanceRate",
  "fallingAttendance",
  "collectedThisMonth",
  "collectedPercent",
  "arrears",
  "occupancy",
  "fullSquads",
  "overdueCount",
  "unusualCount",
  "totalDue",
  "invoiceNumber",
  "payer",
  "athlete",
  "child",
  "team",
  "amountDue",
  "daysOverdue",
  "remindedOn",
  "issuedOn",
  "dueOn",
  "total",
  "planPrice",
  "reasons",
  "startsAt",
  "session",
  "venue",
  "sessionsAvailable",
  "sessionsReserved",
  "space",
  "percentUsed",
  "percentUsedTotal",
  "hires",
] as const;
export type McpCardLabel = (typeof MCP_CARD_LABELS)[number];

/** The reasons an unusual invoice can carry (`ai.mcpCard.reason.<reason>`). */
export const MCP_CARD_REASONS = ["differs_from_plan_price", "possible_duplicate"] as const;
export type McpCardReason = (typeof MCP_CARD_REASONS)[number];

/** How a value is written: text as returned, or a number, percent or date in the host's locale. */
export type McpCardFormat = "text" | "number" | "percent" | "date" | "datetime" | "reasons";

export type McpCardCell = string | number | null;

export interface McpCardFigure {
  label: McpCardLabel;
  value: string | number;
  format: McpCardFormat;
  /** A change in percentage points against the period before, when the tool returned one. */
  changePoints?: number | null;
}

export interface McpCardColumn {
  key: string;
  label: McpCardLabel;
  format: McpCardFormat;
}

export interface McpCardRow {
  cells: Record<string, McpCardCell>;
}

export interface McpCardPoint {
  label: string;
  value: number;
}

/** The title of a read card (`ai.mcpCard.title.<tool>`). */
export type McpCardTitle = McpCardTool;

export type McpCard =
  | { kind: "kpis"; title: McpCardTitle; asOf: string | null; figures: McpCardFigure[] }
  | {
      kind: "table";
      title: McpCardTitle;
      summary: McpCardFigure[];
      columns: McpCardColumn[];
      rows: McpCardRow[];
      /** Rows the tool listed beyond what the card shows. */
      more: number;
      /** Records the tool held back for a child without AI consent (counted, never named). */
      withheld: number;
    }
  | {
      kind: "chart";
      title: McpCardTitle;
      summary: McpCardFigure[];
      series: McpCardLabel;
      format: "number" | "percent";
      points: McpCardPoint[];
    }
  | {
      kind: "approval";
      /** waiting: the person approves it in Academorix; done: it ran after their approval. */
      state: "waiting" | "done";
      /** The server-built preview: its first line and the rest (empty once done). */
      title: string | null;
      lines: string[];
    };

// --- record ids ---------------------------------------------------------------------------------

const PREFIXES = new Set<string>(Object.values(ID_PREFIX));
const ID_TOKEN = /\b([a-z][a-z0-9]{1,7})_([A-Za-z0-9][A-Za-z0-9_-]*)/g;

/** Whether a text is exactly one Academorix record id (`ath_…`, `inv_…`, every ids.ts prefix). */
export function isRecordId(v: string): boolean {
  const m = /^([a-z][a-z0-9]{1,7})_[A-Za-z0-9][A-Za-z0-9_-]*$/.exec(v.trim());
  return m !== null && PREFIXES.has(m[1] ?? "");
}

/** A text with every record id in it cut to "…" (a sealed handle `h_…` is not an id). */
export function withoutRecordIds(v: string): string {
  return v.replace(ID_TOKEN, (token: string, prefix: string) =>
    PREFIXES.has(prefix) ? "…" : token,
  );
}

/** Every record id anywhere in a value (for the tests and the server's own guard). */
export function recordIdsIn(value: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string") {
      for (const m of v.matchAll(ID_TOKEN)) if (PREFIXES.has(m[1] ?? "")) out.push(m[0]);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (isRecord(v)) Object.values(v).forEach(walk);
  };
  walk(value);
  return out;
}

// --- reading a result ---------------------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const field = (v: unknown, key: string): unknown => (isRecord(v) ? v[key] : undefined);

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const finite = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/** A text value as a card shows it: trimmed, clipped, never a record id (an id is no value). */
function text(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t || isRecordId(t)) return null;
  return withoutRecordIds(t).slice(0, MAX_TEXT);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ][0-9:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** A date or time value: an ISO text as returned, nothing else. */
function isoText(v: unknown): string | null {
  return typeof v === "string" && ISO_DATE.test(v.trim()) ? v.trim() : null;
}

function cellOf(v: unknown, format: McpCardFormat): McpCardCell {
  switch (format) {
    case "number":
    case "percent":
      return finite(v);
    case "date":
    case "datetime":
      return isoText(v);
    case "reasons": {
      const known = list(v).filter((r): r is McpCardReason =>
        MCP_CARD_REASONS.some((x) => x === r),
      );
      return known.length ? known.join(",") : null;
    }
    case "text":
      return text(v);
  }
}

/** A figure, or nothing when the tool didn't return the value. */
function figure(
  label: McpCardLabel,
  v: unknown,
  format: McpCardFormat,
  changePoints?: unknown,
): McpCardFigure[] {
  const value = format === "number" || format === "percent" ? finite(v) : text(v);
  if (value === null) return [];
  const change = finite(changePoints);
  return [{ label, value, format, ...(change === null ? {} : { changePoints: change }) }];
}

const column = (key: string, label: McpCardLabel, format: McpCardFormat): McpCardColumn => ({
  key,
  label,
  format,
});

/** The rows of a table: the listed fields only, at most MCP_CARD_MAX_ROWS. */
function tableOf(
  title: McpCardTitle,
  items: unknown[],
  columns: McpCardColumn[],
  summary: McpCardFigure[],
  withheld: unknown,
): McpCard {
  const shown = items.filter(isRecord).slice(0, MCP_CARD_MAX_ROWS);
  return {
    kind: "table",
    title,
    summary,
    columns,
    rows: shown.map((item) => ({
      cells: Object.fromEntries(columns.map((c) => [c.key, cellOf(item[c.key], c.format)])),
    })),
    more: Math.max(0, items.length - shown.length),
    withheld: Math.max(0, Math.trunc(finite(withheld) ?? 0)),
  };
}

/** The read card of one opted-in tool from its structuredContent, or null when it has none. */
export function mcpReadCard(tool: string, structured: unknown): McpCard | null {
  if (!isCardTool(tool) || !isRecord(structured)) return null;
  const s = structured;
  switch (tool) {
    case "academy_trends": {
      const att = field(s, "attendance");
      const col = field(s, "collections");
      const arr = field(s, "arrears");
      const cap = field(s, "capacity");
      const figures = [
        ...figure(
          "attendanceRate",
          field(att, "ratePercentLast30Days"),
          "percent",
          field(att, "changeInPoints"),
        ),
        ...figure("fallingAttendance", field(att, "athletesWithFallingAttendance"), "number"),
        ...figure("collectedThisMonth", field(col, "collectedThisMonth"), "text"),
        ...figure("collectedPercent", field(col, "collectedPercent"), "percent"),
        ...figure("arrears", field(arr, "total"), "text"),
        ...figure("occupancy", field(cap, "occupancyPercent"), "percent"),
        ...figure("fullSquads", field(cap, "fullSquads"), "number"),
      ];
      if (!figures.length) return null;
      return { kind: "kpis", title: tool, asOf: isoText(s.asOf), figures };
    }
    case "venue_occupancy": {
      const points = list(s.spaces)
        .filter(isRecord)
        .flatMap((r): McpCardPoint[] => {
          const label = text(r.space);
          const value = finite(r.percentUsed);
          return label === null || value === null ? [] : [{ label, value }];
        })
        .slice(0, MCP_CARD_MAX_POINTS);
      const totals = s.totals;
      return {
        kind: "chart",
        title: tool,
        series: "percentUsed",
        format: "percent",
        points,
        summary: [
          ...figure("percentUsedTotal", field(totals, "percentUsed"), "percent"),
          ...figure("hires", field(totals, "hireCount"), "number"),
        ],
      };
    }
    case "overdue_invoices":
      return tableOf(
        tool,
        list(s.invoices),
        [
          column("number", "invoiceNumber", "text"),
          column("payer", "payer", "text"),
          column("athlete", "athlete", "text"),
          column("team", "team", "text"),
          column("amountDue", "amountDue", "text"),
          column("daysOverdue", "daysOverdue", "number"),
          column("remindedOn", "remindedOn", "date"),
        ],
        [...figure("overdueCount", s.count, "number"), ...figure("totalDue", s.totalDue, "text")],
        s.invoicesOfAthletesWithoutAiConsent,
      );
    case "unusual_invoices":
      return tableOf(
        tool,
        list(s.invoices),
        [
          column("number", "invoiceNumber", "text"),
          column("payer", "payer", "text"),
          column("issuedOn", "issuedOn", "date"),
          column("total", "total", "text"),
          column("planPrice", "planPrice", "text"),
          column("reasons", "reasons", "reasons"),
        ],
        figure("unusualCount", s.count, "number"),
        s.invoicesOfAthletesWithoutAiConsent,
      );
    case "my_schedule":
      return tableOf(
        tool,
        [...list(s.today), ...list(s.nextSevenDays)],
        [
          column("startsAt", "startsAt", "datetime"),
          column("title", "session", "text"),
          column("team", "team", "text"),
          column("venue", "venue", "text"),
        ],
        [],
        0,
      );
    case "child_balances":
      return tableOf(
        tool,
        list(s.children),
        [
          column("firstName", "child", "text"),
          column("sessionsAvailable", "sessionsAvailable", "number"),
          column("sessionsReserved", "sessionsReserved", "number"),
        ],
        [],
        0,
      );
    case "explain_charges":
      return tableOf(
        tool,
        list(s.invoices),
        [
          column("number", "invoiceNumber", "text"),
          column("child", "child", "text"),
          column("issuedOn", "issuedOn", "date"),
          column("dueOn", "dueOn", "date"),
          column("total", "total", "text"),
          column("amountDue", "amountDue", "text"),
        ],
        [],
        s.invoicesWithoutAiConsent,
      );
  }
}

/** A tool result as the card builders read it (MCP `CallToolResult`). */
export interface McpCardSource {
  content: readonly { type: string; text?: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}

/** The text of a result's first text part. */
function resultText(r: McpCardSource): string {
  const part = r.content.find((c) => c.type === "text");
  return typeof part?.text === "string" ? part.text : "";
}

/**
 * The approval preview of a write's result. While the person hasn't approved, the preview is
 * the first paragraph of the text the write answered (the server's title, lines and amount,
 * never the model's words); once it ran, the card says so and shows nothing of the result.
 */
export function mcpApprovalCard(r: McpCardSource): McpCard | null {
  if (r.isError) return null;
  if (field(r.structuredContent, "needsConfirmation") !== true)
    return { kind: "approval", state: "done", title: null, lines: [] };
  const preview = resultText(r).split("\n\n")[0] ?? "";
  const lines = preview
    .split("\n")
    .map((l) => text(l))
    .filter((l): l is string => l !== null)
    .slice(0, MCP_CARD_MAX_LINES + 1);
  return { kind: "approval", state: "waiting", title: lines[0] ?? null, lines: lines.slice(1) };
}

/** The card for one tool result, or null (the tool has no card, or the result is an error). */
export function mcpCardFor(tool: string, kind: "read" | "write", r: McpCardSource): McpCard | null {
  const card = mcpCardKindFor(tool, kind);
  if (!card || r.isError) return null;
  return card === "approval" ? mcpApprovalCard(r) : mcpReadCard(tool, r.structuredContent);
}

// --- the guarantee ------------------------------------------------------------------------------

/** Every value a card shows (its data; labels and titles are catalogue keys, not data). */
export function mcpCardValues(card: McpCard): (string | number)[] {
  const fig = (f: McpCardFigure[]): (string | number)[] =>
    f.flatMap((x): (string | number)[] =>
      typeof x.changePoints === "number" ? [x.value, x.changePoints] : [x.value],
    );
  const cell = (c: McpCardCell): (string | number)[] =>
    c === null ? [] : typeof c === "string" ? c.split(",") : [c];
  switch (card.kind) {
    case "kpis":
      return [...fig(card.figures), ...(card.asOf ? [card.asOf] : [])];
    case "table":
      return [
        ...fig(card.summary),
        ...card.rows.flatMap((r) => Object.values(r.cells).flatMap(cell)),
      ];
    case "chart":
      return [
        ...fig(card.summary),
        ...card.points.flatMap((p): (string | number)[] => [p.label, p.value]),
      ];
    case "approval":
      return [...(card.title ? [card.title] : []), ...card.lines];
  }
}

/** Every string and number in a value, at any depth (keys included: reasons are values). */
function leaves(value: unknown, out: { strings: string[]; numbers: Set<number> }): void {
  if (typeof value === "string") out.strings.push(value);
  else if (typeof value === "number") out.numbers.add(value);
  else if (Array.isArray(value)) for (const v of value) leaves(v, out);
  else if (isRecord(value)) for (const v of Object.values(value)) leaves(v, out);
}

/**
 * Whether every value of a card comes from the tool's own result: a number the result holds, a
 * text found in one of its texts (an id cut to "…" matches around the cut). The card can't carry
 * data the tool didn't return.
 */
export function cardDataWithin(card: McpCard, r: McpCardSource): boolean {
  const found = { strings: [resultText(r)], numbers: new Set<number>() };
  leaves(r.structuredContent, found);
  const inText = (s: string) =>
    s
      .split("…")
      .map((piece) => piece.trim())
      .filter(Boolean)
      .every((piece) => found.strings.some((t) => t.includes(piece)));
  return mcpCardValues(card).every((v) =>
    typeof v === "number" ? found.numbers.has(v) : inText(v),
  );
}

/** Reads a card model back from a tool result's `_meta` (the view's side; anything else is null). */
export function mcpCardOfMeta(meta: unknown): McpCard | null {
  const card = field(meta, MCP_CARD_RESULT_META);
  if (!isRecord(card) || !isMcpCardKind(card.kind)) return null;
  return isMcpCard(card) ? card : null;
}

const isLabel = (v: unknown): v is McpCardLabel =>
  typeof v === "string" && MCP_CARD_LABELS.some((l) => l === v);
const isTitle = (v: unknown): v is McpCardTitle => typeof v === "string" && isCardTool(v);
const FORMATS: readonly McpCardFormat[] = [
  "text",
  "number",
  "percent",
  "date",
  "datetime",
  "reasons",
];
const isFormat = (v: unknown): v is McpCardFormat =>
  typeof v === "string" && FORMATS.some((f) => f === v);
const isCell = (v: unknown): v is McpCardCell =>
  v === null || typeof v === "string" || finite(v) !== null;
const isFigure = (v: unknown): v is McpCardFigure =>
  isRecord(v) &&
  isLabel(v.label) &&
  isFormat(v.format) &&
  (typeof v.value === "string" || finite(v.value) !== null) &&
  (v.changePoints === undefined || v.changePoints === null || finite(v.changePoints) !== null);
const isFigures = (v: unknown): v is McpCardFigure[] => Array.isArray(v) && v.every(isFigure);
const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === "string");

/** A strict check of a card model's shape (the view draws nothing it can't check). */
export function isMcpCard(v: unknown): v is McpCard {
  if (!isRecord(v)) return false;
  switch (v.kind) {
    case "kpis":
      return (
        isTitle(v.title) && (v.asOf === null || typeof v.asOf === "string") && isFigures(v.figures)
      );
    case "table":
      return (
        isTitle(v.title) &&
        isFigures(v.summary) &&
        Array.isArray(v.columns) &&
        v.columns.every(
          (c) => isRecord(c) && typeof c.key === "string" && isLabel(c.label) && isFormat(c.format),
        ) &&
        Array.isArray(v.rows) &&
        v.rows.length <= MCP_CARD_MAX_ROWS &&
        v.rows.every(
          (r) => isRecord(r) && isRecord(r.cells) && Object.values(r.cells).every(isCell),
        ) &&
        finite(v.more) !== null &&
        finite(v.withheld) !== null
      );
    case "chart":
      return (
        isTitle(v.title) &&
        isFigures(v.summary) &&
        isLabel(v.series) &&
        (v.format === "number" || v.format === "percent") &&
        Array.isArray(v.points) &&
        v.points.length <= MCP_CARD_MAX_POINTS &&
        v.points.every(
          (p) => isRecord(p) && typeof p.label === "string" && finite(p.value) !== null,
        )
      );
    case "approval":
      return (
        (v.state === "waiting" || v.state === "done") &&
        (v.title === null || typeof v.title === "string") &&
        isStrings(v.lines) &&
        v.lines.length <= MCP_CARD_MAX_LINES
      );
    default:
      return false;
  }
}
