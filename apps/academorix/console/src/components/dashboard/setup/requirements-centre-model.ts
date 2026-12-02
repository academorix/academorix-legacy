/**
 * @file requirements-centre-model.ts
 * @description The console Requirements centre's rules (ACA-2585), kept apart from the screen so
 * they are tested on their own. The page reads `GET /tenancy/requirements` (`GoLiveRequirements`)
 * and lays it out as the approved board's A1 "by type" checklist: academy acceptances, named
 * people, then verification and provider items. Every agreement is its own row with its own action;
 * nothing is ever shown as accepted unless the server returned an acceptance for the version in
 * force. Who may accept is the server's `canAccept`, passed through and never worked out here. A
 * deep link (`/settings/requirements#terms`, `#safeguarding_lead`) names one row by its key.
 * The safeguarding lead is named from its own drawer (ACA-2881, board section C, the address
 * `?item=safeguarding-lead`): an owner or admin asks another staff member, who accepts; while a
 * request waits the row says who was asked and until when. Who may ask is the server's
 * `canNominate` (`GET /iam/safeguarding-lead`), passed through and never worked out here.
 * ACA-2886: a lead and a deputy request may wait side by side (one line each); a finished row
 * names the lead and deputy and offers "Change" (the same drawer: a new request that replaces the
 * holder only once accepted), never as the page's accent action.
 * ACA-3101 (CTO ruling 2 Dec): go-live needs at least one safeguarding lead, branch or root. With
 * branch leads only the server marks the item done and says `academyWide: false`; the row then
 * shows as a to-do that is not required to go live, linking to the DSL rota (Health, Pickup and
 * safeguarding), never as a blocker.
 */
import type {
  AcceptAgreementInput,
  GoLiveAgreement,
  GoLiveAgreementDocument,
  GoLiveRequirementItem,
  GoLiveRequirements,
} from "@academorix/api";
import { REQUIREMENT_KEYS, type RequirementKey } from "@academorix/domain";

/** The board's groups, in order: accept, name, connect or verify. */
export type CentreGroup = "acceptance" | "people" | "verification";
export const CENTRE_GROUPS: readonly CentreGroup[] = ["acceptance", "people", "verification"];

/** The "Show" segment (`?show=`): every row, or the rows that need the academy, wait or are done. */
export type CentreFilter = "all" | "needs" | "waiting" | "done";
export const CENTRE_FILTERS: readonly CentreFilter[] = ["all", "needs", "waiting", "done"];

/**
 * What a row says about itself, in words (and an icon) on screen.
 * - `todo`: nothing accepted or sent yet.
 * - `redo`: an earlier version of the agreement was accepted; the version in force was not.
 * - `unavailable`: the agreement can't be accepted yet (the founding agreement before it is published).
 * - `review`: sent; someone at Academorix is checking it.
 * - `changes`: the reviewer asked for it again. `rejected`: the reviewer refused it.
 * - `done`: accepted (this version) or approved.
 */
export type RowState = "todo" | "redo" | "unavailable" | "review" | "changes" | "rejected" | "done";

/** Where a row's one action leads. */
export type RowAction =
  | { kind: "accept"; renewal: boolean }
  | { kind: "link"; to: string }
  | { kind: "documents" }
  /**
   * Open the safeguarding lead drawer: to ask someone, (`pending`) to see the open requests, or
   * (`change`, ACA-2886) to replace the lead or deputy of a finished row.
   */
  | { kind: "name"; pending: boolean; change: boolean };

/** One open request to be the lead or the deputy: who was asked and until when. */
export interface LeadRequest {
  nomineeName: string;
  expiresAt: string;
  position: "lead" | "deputy";
}

/**
 * The safeguarding lead facts the centre needs from `GET /iam/safeguarding-lead` (ACA-2881):
 * whether this person may ask (the server's answer), the academy's open requests (lead first,
 * then deputy; ACA-2886), and who holds each position now (null when nobody accepted through the
 * drawer, e.g. a lead given in Users and roles).
 */
export interface LeadFacts {
  canNominate: boolean;
  open: readonly LeadRequest[];
  current: { lead: string | null; deputy: string | null };
}

export interface CentreRow {
  key: RequirementKey;
  group: CentreGroup;
  state: RowState;
  /** Counts toward the go-live gate ("Required to go live"). */
  gates: boolean;
  /** The agreement behind an acceptance row; null for every other row. */
  agreement: GoLiveAgreement | null;
  item: GoLiveRequirementItem | null;
  /** The row's one action, or null when there is nothing for this person to do here. */
  action: RowAction | null;
  /** The safeguarding lead row only: the open requests (who was asked, until when), else empty. */
  leadRequests: readonly LeadRequest[];
  /** The safeguarding lead row only: who holds the lead and deputy positions, else null. */
  leadHolders: LeadFacts["current"] | null;
  /**
   * The safeguarding lead row only (ACA-3101): the academy has branch leads but no academy-wide
   * one. The row is a to-do, not required to go live, and links to the DSL rota.
   */
  academyWideTodo: boolean;
}

/** Where a derived item is finished in the console (the same places the go-live steps link to). */
const LINKS: Readonly<Partial<Record<RequirementKey, string>>> = {
  payout_details: "/settings/pay",
  staff_background_checks: "/people/staff",
  sms_sender_name: "/settings/notifications",
};

/** The DSL rota (ACA-3101): Health, Pickup and safeguarding, whose first card is the rota. */
export const DSL_ROTA_HREF = "/health/pickup";

/**
 * True when the server says the safeguarding lead item is done with branch leads only
 * (`academyWide: false`, ACA-3101): go-live is allowed and naming an academy-wide lead is a to-do.
 * Read from the server's detail, never worked out here.
 */
export function academyWideTodo(i: GoLiveRequirementItem): boolean {
  return (
    i.key === "safeguarding_lead" &&
    i.status === "done" &&
    i.detail?.kind === "safeguarding_lead" &&
    i.detail.academyWide === false
  );
}

/** The search parameter that opens a single-item drawer, and the safeguarding lead's value. */
export const ITEM_PARAM = "item";
export const LEAD_ITEM = "safeguarding-lead";

/** The address of the safeguarding lead drawer (ids only, never a name: ui.md 5g.3). */
export const leadDrawerHref = (): string => `/settings/requirements?${ITEM_PARAM}=${LEAD_ITEM}`;

/** Items whose documents are sent from the "Documents asked for" card on the same page (ACA-2444). */
const DOCUMENT_KEYS: readonly RequirementKey[] = [
  "trade_licence",
  "owner_identity",
  "coach_identity",
  "signatory_authority",
];

/** The id of the "Documents asked for" card, where the document rows' action moves focus. */
export const DOCUMENTS_ANCHOR = "requirement-documents";

/** The element id of a row (a deep link's target). */
export const rowId = (key: RequirementKey): string => `requirement-${key}`;

const AGREEMENT_KEYS: readonly RequirementKey[] = [
  "terms",
  "dpa",
  "founding_agreement",
  "privacy_notice",
];

/** Which board group a key sits in. */
export function groupOf(key: RequirementKey): CentreGroup {
  if (AGREEMENT_KEYS.includes(key)) return "acceptance";
  if (key === "safeguarding_lead" || key === "signatory_authority") return "people";
  return "verification";
}

/**
 * An agreement's state. Done only with an acceptance the server says satisfies the version in force;
 * anything else is to do (or to do again), so nothing is ever pre-ticked.
 */
export function agreementState(a: GoLiveAgreement): RowState {
  if (!a.available || a.version === null) return "unavailable";
  if (a.acceptance !== null && a.acceptance.version.length > 0) return "done";
  if (a.renewal !== null) return "redo";
  return "todo";
}

/** A requirement item's state, from the server's status word. */
export function itemState(i: GoLiveRequirementItem): RowState {
  switch (i.status) {
    case "done":
      return "done";
    case "in_review":
      return "review";
    case "changes_requested":
      return "changes";
    case "rejected":
      return "rejected";
    default:
      return "todo";
  }
}

const OPEN: readonly RowState[] = ["todo", "redo", "changes", "rejected"];

/** True while the row needs the academy to act. */
export const needsAcademy = (s: RowState): boolean => OPEN.includes(s);

/** The segment a row falls under. */
export function filterOf(s: RowState): Exclude<CentreFilter, "all"> {
  if (s === "done") return "done";
  if (s === "review" || s === "unavailable") return "waiting";
  return "needs";
}

/**
 * The one action of a row. An acceptance is offered only while the version in force is to do and
 * the server said this person may accept (`canAccept`); it is one agreement per action. The
 * safeguarding lead is named only when the server said this person may ask (`canNominate`): open
 * requests are offered to see (and cancel) whatever the row's state, a new one while the item is
 * open, and "Change" once it is done (ACA-2886).
 */
export function actionOf(
  key: RequirementKey,
  state: RowState,
  canAccept: boolean,
  lead: LeadFacts | null = null,
): RowAction | null {
  if (key === "safeguarding_lead") {
    if (!lead?.canNominate) return null;
    if (lead.open.length > 0) return { kind: "name", pending: true, change: false };
    if (needsAcademy(state)) return { kind: "name", pending: false, change: false };
    return state === "done" ? { kind: "name", pending: false, change: true } : null;
  }
  if (!needsAcademy(state)) return null;
  if (AGREEMENT_KEYS.includes(key))
    return canAccept && (state === "todo" || state === "redo")
      ? { kind: "accept", renewal: state === "redo" }
      : null;
  if (DOCUMENT_KEYS.includes(key)) return { kind: "documents" };
  const to = LINKS[key];
  return to ? { kind: "link", to } : null;
}

/**
 * Every row of the page, in the server's order, grouped by the board's types. `lead` is the
 * safeguarding lead answer (null while it loads or when this person can't read it: no action).
 */
export function centreRows(page: GoLiveRequirements, lead: LeadFacts | null = null): CentreRow[] {
  const agreements = new Map<RequirementKey, GoLiveAgreement>(
    page.agreements.map((a) => [a.kind, a]),
  );
  return page.items.map((item) => {
    const agreement = agreements.get(item.key) ?? null;
    // ACA-3101: branch leads only: a to-do that never blocks going live, linking to the DSL rota
    // (an open request to be the lead stays reachable first).
    const wide = !agreement && academyWideTodo(item);
    const state = agreement ? agreementState(agreement) : wide ? "todo" : itemState(item);
    const action: RowAction | null = wide
      ? lead?.canNominate && lead.open.length > 0
        ? { kind: "name", pending: true, change: false }
        : { kind: "link", to: DSL_ROTA_HREF }
      : actionOf(item.key, state, page.canAccept, lead);
    return {
      key: item.key,
      group: groupOf(item.key),
      state,
      gates: wide ? false : item.gates,
      agreement,
      item: agreement ? null : item,
      action,
      leadRequests: item.key === "safeguarding_lead" ? (lead?.open ?? []) : [],
      leadHolders: item.key === "safeguarding_lead" ? (lead?.current ?? null) : null,
      academyWideTodo: wide,
    };
  });
}

/** The rows a segment shows. */
export const visibleRows = (rows: readonly CentreRow[], f: CentreFilter): CentreRow[] =>
  f === "all" ? [...rows] : rows.filter((r) => filterOf(r.state) === f);

/**
 * The single accent action of the view (ui.md 5g.4, the board's "one primary per view"): the first
 * row with an action that is required to go live, else the first row with an action.
 */
export function primaryKey(rows: readonly CentreRow[]): RequirementKey | null {
  // A request that waits for someone else's answer is not this person's next step, and changing
  // a finished row (ACA-2886) never is either.
  const acting = rows.filter(
    (r) =>
      r.action !== null && !(r.action.kind === "name" && (r.action.pending || r.action.change)),
  );
  return (acting.find((r) => r.gates) ?? acting[0])?.key ?? null;
}

export interface CentreSummary {
  done: number;
  total: number;
  needs: number;
  waiting: number;
  /** The gating rows not done yet, in order ("To go live, 2 left: …"). */
  goLiveLeft: RequirementKey[];
}

export function summaryOf(rows: readonly CentreRow[]): CentreSummary {
  return {
    done: rows.filter((r) => r.state === "done").length,
    total: rows.length,
    needs: rows.filter((r) => filterOf(r.state) === "needs").length,
    waiting: rows.filter((r) => filterOf(r.state) === "waiting").length,
    goLiveLeft: rows.filter((r) => r.gates && r.state !== "done").map((r) => r.key),
  };
}

/** Done and total within one group (the group header's "2 of 4 done"). */
export function groupCount(rows: readonly CentreRow[], g: CentreGroup) {
  const its = rows.filter((r) => r.group === g);
  return { done: its.filter((r) => r.state === "done").length, total: its.length };
}

/**
 * The key a deep link names (`#terms`, `#safeguarding_lead`), or null when it names no requirement.
 * A malformed escape in the address (`#terms%`, `#%E0%A4%A`) names nothing: it never throws, so a
 * bad link can't take the page down (the hash is read during render).
 */
export function hashKey(hash: string): RequirementKey | null {
  let raw: string;
  try {
    raw = decodeURIComponent(hash.replace(/^#/, "")).trim();
  } catch {
    return null;
  }
  return REQUIREMENT_KEYS.find((k) => k === raw) ?? null;
}

/**
 * What a deep link opens: the named row, and its acceptance dialog when that agreement is to do
 * and this person may accept it. A key the academy doesn't owe opens nothing.
 */
export function deepLinkTarget(
  hash: string,
  rows: readonly CentreRow[],
): { key: RequirementKey; openAccept: boolean } | null {
  const key = hashKey(hash);
  if (!key) return null;
  const row = rows.find((r) => r.key === key);
  if (!row) return null;
  return { key, openAccept: row.action?.kind === "accept" };
}

/** The document shown for the reader's language (the agreement's own languages: en, ar), else the first. */
export function documentFor(a: GoLiveAgreement, uiLocale: string): GoLiveAgreementDocument | null {
  const lang = uiLocale.split("-")[0];
  return a.documents.find((d) => d.locale === lang) ?? a.documents[0] ?? null;
}

/** Signer name limits (the server checks the same, and decides). */
export const SIGNER_NAME_MIN = 2;
export const SIGNER_NAME_MAX = 120;

export const signerNameOk = (name: string): boolean => {
  const n = name.trim().length;
  return n >= SIGNER_NAME_MIN && n <= SIGNER_NAME_MAX;
};

/**
 * The acceptance as sent: exactly the version, language and hash the dialog showed for this one
 * agreement, plus the typed name. Null when there is nothing that can be accepted (no version or
 * no document), so nothing is ever sent with a version the client made up.
 */
export function acceptInput(
  a: GoLiveAgreement,
  doc: GoLiveAgreementDocument | null,
  signerName: string,
): Omit<AcceptAgreementInput, "idempotencyKey"> | null {
  if (a.version === null || !a.available || doc === null) return null;
  if (!a.documents.some((d) => d.locale === doc.locale && d.sha256 === doc.sha256)) return null;
  return {
    kind: a.kind,
    version: a.version,
    locale: doc.locale,
    documentSha256: doc.sha256,
    signerName: signerName.trim(),
  };
}

/**
 * A public document path made absolute on the Academorix site (`toSite`, the console's
 * `landingUrl`); an https link stays as it is; anything else is no link at all.
 */
export function documentHref(path: string, toSite: (p: string) => string): string | null {
  if (path.startsWith("https://")) return path;
  if (path.startsWith("/") && !path.startsWith("//")) return toSite(path);
  return null;
}
