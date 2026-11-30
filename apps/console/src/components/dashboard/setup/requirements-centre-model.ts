/**
 * @file requirements-centre-model.ts
 * @description The console Requirements centre's rules (ACA-2585), kept apart from the screen so
 * they are tested on their own. The page reads `GET /tenancy/requirements` (`GoLiveRequirements`)
 * and lays it out as the approved board's A1 "by type" checklist: academy acceptances, named
 * people, then verification and provider items. Every agreement is its own row with its own action;
 * nothing is ever shown as accepted unless the server returned an acceptance for the version in
 * force. Who may accept is the server's `canAccept`, passed through and never worked out here. A
 * deep link (`/settings/requirements#terms`, `#safeguarding_lead`) names one row by its key.
 * Naming a safeguarding lead can't be done from the console yet (Users and roles refuses the
 * role), so that row has no action and says in words that it is coming.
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
  | { kind: "documents" };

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
  /**
   * True while the item is open but can't be finished from the console yet: the row shows a plain
   * line saying it is coming (never a button that leads nowhere).
   */
  soon: boolean;
}

/** Where a derived item is finished in the console (the same places the go-live steps link to). */
const LINKS: Readonly<Partial<Record<RequirementKey, string>>> = {
  payout_details: "/settings/pay",
  staff_background_checks: "/people/staff",
  sms_sender_name: "/settings/notifications",
};

/**
 * Items the console can't finish yet. The safeguarding lead is not given in Users and roles (it
 * refuses the role), and naming one from here is still to come, so the row says so instead.
 */
const SOON_KEYS: readonly RequirementKey[] = ["safeguarding_lead"];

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

/** True while an open item can't be finished from the console yet (the row's "coming" line). */
export const comingSoon = (key: RequirementKey, state: RowState): boolean =>
  SOON_KEYS.includes(key) && needsAcademy(state);

/** The segment a row falls under. */
export function filterOf(s: RowState): Exclude<CentreFilter, "all"> {
  if (s === "done") return "done";
  if (s === "review" || s === "unavailable") return "waiting";
  return "needs";
}

/**
 * The one action of a row. An acceptance is offered only while the version in force is to do and
 * the server said this person may accept (`canAccept`); it is one agreement per action.
 */
export function actionOf(
  key: RequirementKey,
  state: RowState,
  canAccept: boolean,
): RowAction | null {
  if (!needsAcademy(state)) return null;
  if (AGREEMENT_KEYS.includes(key))
    return canAccept && (state === "todo" || state === "redo")
      ? { kind: "accept", renewal: state === "redo" }
      : null;
  if (DOCUMENT_KEYS.includes(key)) return { kind: "documents" };
  const to = LINKS[key];
  return to ? { kind: "link", to } : null;
}

/** Every row of the page, in the server's order, grouped by the board's types. */
export function centreRows(page: GoLiveRequirements): CentreRow[] {
  const agreements = new Map<RequirementKey, GoLiveAgreement>(
    page.agreements.map((a) => [a.kind, a]),
  );
  return page.items.map((item) => {
    const agreement = agreements.get(item.key) ?? null;
    const state = agreement ? agreementState(agreement) : itemState(item);
    return {
      key: item.key,
      group: groupOf(item.key),
      state,
      gates: item.gates,
      agreement,
      item: agreement ? null : item,
      action: actionOf(item.key, state, page.canAccept),
      soon: comingSoon(item.key, state),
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
  const acting = rows.filter((r) => r.action !== null);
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
