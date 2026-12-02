import { newPublicId, withTenant } from "@academorix/db";
import { describeResource, isFacility, localDateOf, validatePricing } from "@academorix/domain";
import { UniqueConstraintViolationException } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError, api, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai, config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { can, requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent } from "../../../../../../platform/service-kit/idempotency";
import { announce, recordChange } from "../../../../../../platform/service-kit/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { loadCtx, lock } from "../../facilities/actions/endpoints.action";
import {
  PriceSuggestionRow,
  ProfileRow,
  type PriceSuggestionBasisRecord,
  type PriceSuggestionRecord,
} from "../../../database/entities/entities";
import { moneyGate } from "../../facilities/functions/gate.function";
import { hireIdempotency } from "../../hire/functions/hire-shared.function";
import { getOrm } from "../../../database/orm";
import {
  callerProblem,
  deciderProblem,
  effectiveStatus,
  isUseBucket,
  LIVE_STATUSES,
  lookbackOf,
  offPeakSuggestions,
  proposalProblem,
  readNotes,
  spaceUseReport,
  SUGGESTION_NOTE_TOOL,
  SUGGESTION_VALID_DAYS,
  suggestionNotePrompt,
  suggestionNoteSystemPrompt,
  suggestionNoteToolSchema,
  templateNote,
  useRangeProblem,
  withOffPeakPrice,
  type SkipReason,
  type SuggestionDraft,
  type UseBucket,
  type UseCell,
} from "./space-money-core";
import {
  actorIdOf,
  resourcesOf,
  supportReason,
  type Resource,
} from "../../facilities/actions/venues.action";

/*
 * Use and money by space, with off-peak price suggestions (ACA-1495, LV8). Threat model:
 * apps/academorix/docs/src/internal/security/threat-model-space-money-aca-1495.md.
 *
 * Every endpoint, in this order, before any read, write or permission-dependent answer:
 *   1. the session's academy (`tenantCaller`; tenant and scope are never request fields);
 *   2. the flag `facilities.spaceMoney` (off everywhere): off = `not_found`, nothing read or stored;
 *   3. the money gate (`payments` module, ACA-2235): off = `money_module_off`;
 *   4. `facilities.manage` somewhere (`requireSpaceManager`), then the exact check at each space's own scope
 *      (a space or a suggestion the caller does not manage is `not_found`, the same answer as another academy's id).
 *
 * A suggestion never applies itself. A manager proposes a price (whole minor units, inside half to one and a half times
 * the price the suggestion was made on); ANOTHER manager approves exactly that price, and the space's price changes in
 * the same transaction, under the academy's facilities lock, only if the space's profile is still the one the suggestion
 * was made on. Nobody approves or rejects their own proposal; nobody proposes, approves or rejects inside a support
 * session. The database repeats the second-person rule (migration 15, CHECK). The Assistant only writes the one plain
 * sentence of each suggestion, from words (never a number, a name or a title), and a note with a digit, a currency, a
 * link or markup is dropped for the fixed sentence: the numbers are always the server's.
 */

export const SPACE_MONEY_FLAG = "facilities.spaceMoney";
/** The AI service's capability name (metered, audited, switchable off by the operator's `ai.capabilities.off`). */
export const PRICE_SUGGESTION_CAPABILITY = "facilities.price-suggestion";
/** The most suggestions one list returns (newest first). */
export const SUGGESTION_LIST_MAX = 200;
const DAY_MS = 86_400_000;

// --- the gates -------------------------------------------------------------------------------------------------------

/** `not_found` while the flag is off for the caller's academy. A flag that cannot be read counts as off (fails closed). */
export async function requireSpaceMoneyOn(a: AuthData): Promise<void> {
  const on = await config.capabilityFlag({ key: SPACE_MONEY_FLAG }, { authData: a }).then(
    (r) => r.on,
    () => false,
  );
  if (!on)
    throw coded.notFound(
      "facilities_space_money_not_available",
      "use and money by space is not available",
    );
}

/**
 * Use, money and prices are for `facilities.manage` staff only. A caller who manages nowhere (front desk, coach,
 * family) is refused before anything is read; the exact check at each space's scope follows. Answers the academy's
 * spaces, which the callers need next.
 */
export async function requireSpaceManager(a: AuthData): Promise<Resource[]> {
  const all = await resourcesOf();
  if (!all.some((r) => isFacility(r) && can(a, "facilities.manage", r.scopePath)))
    requirePermission(a, "facilities.manage", null);
  return all;
}

const suggestionNotFound = () =>
  coded.notFound("facilities_price_suggestion_not_found", "price suggestion not found");
const stale = () =>
  coded.aborted(
    "facilities_price_suggestion_changed_while_you_were",
    "this price suggestion changed while you were looking at it: reload and try again",
  );
const priceChanged = () =>
  coded.aborted(
    "facilities_price_changed_since_suggestion",
    "the space's price or settings changed since this suggestion was made: make new suggestions",
  );
const expired = () =>
  coded.failedPrecondition(
    "facilities_price_suggestion_expired",
    "this price suggestion has expired: make new suggestions",
  );
const wrongStatus = (what: string) =>
  coded.failedPrecondition("facilities_price_suggestion_not_open", what);

/** No price is proposed, approved or rejected by an operator acting for a member. */
function refuseSupportSession(a: AuthData): void {
  if (a.actingFor)
    throw coded.permissionDenied(
      "facilities_price_change_in_support_session",
      "a price change can't be proposed or decided inside a support session",
    );
}

/**
 * A price change is proposed, decided, withdrawn or dismissed by a person signed in to the academy: never an academy
 * API key, never a system job (`callerProblem`). Checked before the replay, like the support-session rule.
 */
function refuseNonPerson(a: AuthData): void {
  if (callerProblem(a) !== null)
    throw coded.permissionDenied(
      "facilities_price_change_needs_a_person",
      "a price change is proposed and decided by a person signed in to the academy",
    );
}

// --- wire ------------------------------------------------------------------------------------------------------------

export interface UseCellWire {
  availableMinutes: number;
  usedMinutes: number;
  /** usedMinutes / availableMinutes in basis points (0..10000). */
  utilisationBps: number;
  offPeakAvailableMinutes: number;
  offPeakUsedMinutes: number;
  offPeakUtilisationBps: number;
  peakAvailableMinutes: number;
  peakUsedMinutes: number;
  hireMinutes: number;
  /** This space's own confirmed hires that start in the bucket. */
  hireCount: number;
  /** Their prices before tax, integer minor units of `currency`. */
  hireIncomeMinor: number;
  pendingHireCount: number;
  pendingHireIncomeMinor: number;
  /** Hires priced in another currency: counted, never added to the income. */
  otherCurrencyHireCount: number;
}

export interface SpaceUseRowWire {
  spaceId: string;
  name: string;
  kind: string;
  branchScopeId: string;
  ownPrice: boolean;
  offPeakHourlyMinor: number | null;
  peakHourlyMinor: number | null;
  cells: UseCellWire[];
  total: UseCellWire;
}

export interface SpaceUseWire {
  from: string;
  to: string;
  /** day | week | month */
  bucket: string;
  currency: string;
  timeZone: string;
  buckets: { start: string; end: string }[];
  rows: SpaceUseRowWire[];
  totals: UseCellWire[];
  total: UseCellWire;
}

const cellWire = (c: UseCell): UseCellWire => ({
  availableMinutes: c.availableMinutes,
  usedMinutes: c.usedMinutes,
  utilisationBps: c.utilisationBps,
  offPeakAvailableMinutes: c.offPeakAvailableMinutes,
  offPeakUsedMinutes: c.offPeakUsedMinutes,
  offPeakUtilisationBps: c.offPeakUtilisationBps,
  peakAvailableMinutes: c.peakAvailableMinutes,
  peakUsedMinutes: c.peakUsedMinutes,
  hireMinutes: c.hireMinutes,
  hireCount: c.hireCount,
  hireIncomeMinor: c.hireIncomeMinor,
  pendingHireCount: c.pendingHireCount,
  pendingHireIncomeMinor: c.pendingHireIncomeMinor,
  otherCurrencyHireCount: c.otherCurrencyHireCount,
});

export interface SuggestionBasisWire {
  from: string;
  to: string;
  offPeakAvailableMinutes: number;
  offPeakUsedMinutes: number;
  offPeakUtilisationBps: number;
  /** 0 = Sunday. */
  quietWeekdays: number[];
}

export interface PriceSuggestionWire {
  id: string;
  spaceId: string;
  spaceName: string;
  spaceKind: string;
  /** open | proposed | applied | rejected | withdrawn | dismissed | superseded | expired */
  status: string;
  /** lower | raise */
  direction: string;
  currency: string;
  /** The space's off-peak price per hour the suggestion was made on, integer minor units. */
  currentMinor: number;
  suggestedMinor: number;
  /** Signed basis points of currentMinor. */
  changeBps: number;
  basis: SuggestionBasisWire;
  /** One plain sentence; `aiGenerated` says whether the Assistant wrote it (the clients label it). */
  note: string;
  aiGenerated: boolean;
  proposedMinor: number | null;
  /** User ids (the client names them from its staff list). */
  proposedBy: string | null;
  proposedAt: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  expiresAt: string;
  /** Optimistic lock: send it back on the next change. */
  version: number;
  createdAt: string;
  updatedAt: string;
  /** The server's answers for this caller (screens hide what they say no to; the server re-checks every one). */
  canPropose: boolean;
  canDecide: boolean;
  canWithdraw: boolean;
  canDismiss: boolean;
}

const basisWire = (b: PriceSuggestionBasisRecord): SuggestionBasisWire => ({
  from: b.from,
  to: b.to,
  offPeakAvailableMinutes: b.offPeakAvailableMinutes,
  offPeakUsedMinutes: b.offPeakUsedMinutes,
  offPeakUtilisationBps: b.offPeakUtilisationBps,
  quietWeekdays: [...b.quietWeekdays],
});

function suggestionWire(
  row: PriceSuggestionRecord,
  a: AuthData,
  all: readonly Resource[],
  now: Date,
): PriceSuggestionWire {
  const status = effectiveStatus(row.status, row.expiresAt, now);
  const space = all.find((r) => r.id === row.spaceId);
  const actor = actorIdOf(a);
  // A move is offered only to a person who manages the space (an API key or a system job reads, never decides).
  const manages = can(a, "facilities.manage", row.scopePath) && callerProblem(a) === null;
  const proposedBy = row.proposedBy ?? null;
  return {
    id: row.id,
    spaceId: row.spaceId,
    spaceName: space ? describeResource(space, all) : "",
    spaceKind: space ? space.kind : "",
    status,
    direction: row.direction,
    currency: row.currency,
    currentMinor: row.currentMinor,
    suggestedMinor: row.suggestedMinor,
    changeBps: row.changeBps,
    basis: basisWire(row.basis),
    note: row.note,
    aiGenerated: row.aiGenerated,
    proposedMinor: row.proposedMinor ?? null,
    proposedBy,
    proposedAt: row.proposedAt?.toISOString() ?? null,
    decidedBy: row.decidedBy ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt.toISOString(),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    canPropose: manages && status === "open" && !a.actingFor,
    canDecide:
      manages &&
      status === "proposed" &&
      deciderProblem(actor, proposedBy, Boolean(a.actingFor)) === null,
    canWithdraw: manages && status === "proposed" && proposedBy === actor,
    canDismiss: manages && status === "open",
  };
}

// --- use and money by space ------------------------------------------------------------------------------------------

/** Use and hire income of every space the caller manages over [from, to] (local dates, at most 366 days). */
export const spaceUse = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/facilities/space-money/use" },
  async (q: {
    from: Query<"from">;
    to: Query<"to">;
    /** day | week | month (default week). */
    bucket?: Query<"bucket">;
    branchScopeId?: Query<"branchScopeId">;
  }): Promise<SpaceUseWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireSpaceMoneyOn(a);
      await moneyGate.requireModule("payments", a.tenantID);
      await requireSpaceManager(a);
      const bucketText = q.bucket ?? "week";
      const problem = useRangeProblem(q.from, q.to, bucketText);
      if (problem || !isUseBucket(bucketText))
        throw coded.invalidArgument(
          "facilities_space_money_range_invalid",
          problem ?? "the bucket is day, week or month",
        );
      const bucket: UseBucket = bucketText;
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const c = await loadCtx(
          em,
          a,
          new Date(`${q.from}T00:00:00Z`),
          new Date(Date.parse(`${q.to}T00:00:00Z`) + DAY_MS),
        );
        const spaceIds = new Set(
          c.resources
            .filter(
              (r) =>
                isFacility(r) &&
                (!q.branchScopeId || r.branchScopeId === q.branchScopeId) &&
                can(a, "facilities.manage", r.scopePath),
            )
            .map((r) => r.id),
        );
        const report = spaceUseReport(
          {
            resources: c.resources,
            profiles: c.profiles,
            blocks: c.blocks,
            bookings: c.bookings,
            sessions: c.sessions,
            from: q.from,
            to: q.to,
            timeZone: c.timeZone,
            currency: c.currency,
          },
          bucket,
          spaceIds,
        );
        return {
          from: q.from,
          to: q.to,
          bucket,
          currency: c.currency,
          timeZone: c.timeZone,
          buckets: report.buckets.map((b) => ({ start: b.start, end: b.end })),
          rows: report.rows.map((r) => ({
            spaceId: r.spaceId,
            name: r.name,
            kind: r.kind,
            branchScopeId: r.branchScopeId,
            ownPrice: r.ownPrice,
            offPeakHourlyMinor: r.offPeakHourlyMinor,
            peakHourlyMinor: r.peakHourlyMinor,
            cells: r.cells.map(cellWire),
            total: cellWire(r.total),
          })),
          totals: report.totals.map(cellWire),
          total: cellWire(report.total),
        };
      });
    }),
);

// --- suggestions: read -----------------------------------------------------------------------------------------------

/** The price suggestions of the spaces the caller manages, newest first: live ones (default) or all. */
export const priceSuggestions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/space-money/suggestions",
  },
  async (q: {
    /** live (open or proposed, the default) | all */
    show?: Query<"show">;
    spaceId?: Query<"spaceId">;
  }): Promise<{ suggestions: PriceSuggestionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await requireSpaceMoneyOn(a);
      await moneyGate.requireModule("payments", a.tenantID);
      const all = await requireSpaceManager(a);
      const show = q.show ?? "live";
      if (show !== "live" && show !== "all")
        throw coded.invalidArgument("facilities_space_money_range_invalid", "show is live or all");
      const now = new Date();
      const orm = await getOrm();
      const rows = await withTenant(orm, a, (em) =>
        em.find(
          PriceSuggestionRow,
          {
            ...(show === "live" ? { status: { $in: [...LIVE_STATUSES] } } : {}),
            ...(q.spaceId ? { spaceId: q.spaceId } : {}),
          },
          { orderBy: { createdAt: "desc" }, limit: SUGGESTION_LIST_MAX },
        ),
      );
      return {
        suggestions: rows
          .filter((row) => can(a, "facilities.manage", row.scopePath))
          .map((row) => suggestionWire(row, a, all, now))
          .filter((w) => show === "all" || w.status === "open" || w.status === "proposed"),
      };
    }),
);

// --- suggestions: run ------------------------------------------------------------------------------------------------

export interface RunPriceSuggestionsRequest {
  idempotencyKey: string;
  /** Only the spaces of one branch (else every space the caller manages). */
  branchScopeId?: string;
}

export interface RunPriceSuggestionsWire {
  /** The look-back the suggestions rest on (local dates). */
  from: string;
  to: string;
  made: PriceSuggestionWire[];
  /** Spaces that got no suggestion, with why (no_price, inherited_price, other_currency, waiting, too_little_time, steady). */
  skipped: { spaceId: string; reason: SkipReason }[];
  /** True when at least one note is the Assistant's. */
  aiGenerated: boolean;
}

/** The Assistant's sentence for each draft; the fixed sentence wherever it is off, refuses or answers unusably. */
async function notesFor(
  drafts: readonly SuggestionDraft[],
): Promise<{ note: string; ai: boolean }[]> {
  const fixed = drafts.map((d) => ({ note: templateNote(d), ai: false }));
  if (!drafts.length) return fixed;
  try {
    const res = await ai.generate({
      capability: PRICE_SUGGESTION_CAPABILITY,
      system: suggestionNoteSystemPrompt(),
      prompt: suggestionNotePrompt(drafts),
      maxOutputTokens: 800,
      contextRecords: 0,
      tools: [
        {
          name: SUGGESTION_NOTE_TOOL,
          description:
            "Give one short plain sentence per price suggestion, by key. Words only: no number, price, currency or date.",
          inputSchema: JSON.stringify(suggestionNoteToolSchema(drafts.length)),
        },
      ],
    });
    const notes = readNotes(
      res.toolCalls.find((c) => c.name === SUGGESTION_NOTE_TOOL)?.input,
      drafts.length,
    );
    return fixed.map((f, i) => {
      const note = notes.get(i);
      return note === undefined ? f : { note, ai: true };
    });
  } catch (e) {
    // The AI service's own refusals (switched off, no credits, notice not accepted) and provider failures: the
    // suggestions stand with the fixed sentence. Only the transport code is logged, never a prompt or an answer.
    warn("space money: the Assistant's notes fell back to the fixed sentence", {
      code: e instanceof APIError ? e.code : "error",
    });
    return fixed;
  }
}

/**
 * Make off-peak price suggestions for the spaces the caller manages, from the last eight full weeks of use. A new run
 * supersedes the open suggestions of every space it looks at; a space with a proposed change waiting gets none. Nothing
 * about any price changes here.
 */
export const runPriceSuggestions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/space-money/suggestions/run",
  },
  async (req: RunPriceSuggestionsRequest): Promise<RunPriceSuggestionsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireSpaceMoneyOn(a);
      await moneyGate.requireModule("payments", a.tenantID);
      await requireSpaceManager(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "runPriceSuggestions", req.idempotencyKey),
        async () => {
          const now = new Date();
          const orm = await getOrm();
          // 1. Read and compute (no lock: nothing is written here).
          const computed = await withTenant(orm, a, async (em) => {
            const c = await loadCtx(
              em,
              a,
              new Date(now.getTime() - 58 * DAY_MS),
              new Date(now.getTime()),
            );
            const today = localDateOf(now, c.timeZone);
            const look = lookbackOf(today);
            const manageable = c.resources.filter(
              (r) =>
                isFacility(r) &&
                (!req.branchScopeId || r.branchScopeId === req.branchScopeId) &&
                can(a, "facilities.manage", r.scopePath),
            );
            const waitingRows = await em.find(PriceSuggestionRow, {
              status: "proposed",
              expiresAt: { $gt: now },
            });
            const run = offPeakSuggestions({
              resources: c.resources,
              profiles: c.profiles,
              blocks: c.blocks,
              bookings: c.bookings,
              sessions: c.sessions,
              from: look.from,
              to: look.to,
              timeZone: c.timeZone,
              currency: c.currency,
              spaceIds: new Set(manageable.map((r) => r.id)),
              waiting: new Set(waitingRows.map((r) => r.spaceId)),
            });
            return { look, run, resources: c.resources, evaluated: manageable.map((r) => r.id) };
          });
          const { look, run } = computed;
          // 2. The Assistant's sentences (outside any transaction: a model call never holds a lock).
          const notes = await notesFor(run.drafts);
          // 3. Write under the academy's facilities lock.
          const expiresAt = new Date(now.getTime() + SUGGESTION_VALID_DAYS * DAY_MS);
          const actor = actorIdOf(a);
          const made = await withTenant(orm, a, async (em) => {
            await lock(em, a.tenantID);
            // Live suggestions past their date expire first (a proposed one too: its numbers are old).
            await em.nativeUpdate(
              PriceSuggestionRow,
              { status: { $in: [...LIVE_STATUSES] }, expiresAt: { $lte: now } },
              { status: "expired", updatedAt: now },
            );
            // Every space this run looked at again: its older open suggestion gives way (to a new one, or to none when
            // its use is steady now). A proposed one waiting for a second person is never touched here.
            if (computed.evaluated.length)
              await em.nativeUpdate(
                PriceSuggestionRow,
                { status: "open", spaceId: { $in: computed.evaluated } },
                { status: "superseded", updatedAt: now },
              );
            const rows = run.drafts.flatMap((d, i) => {
              const space = computed.resources.find((r) => r.id === d.spaceId);
              if (!space) return [];
              const n = notes[i] ?? { note: templateNote(d), ai: false };
              return [
                em.create(PriceSuggestionRow, {
                  id: newPublicId("priceSuggestion"),
                  tenantId: a.tenantID,
                  scopeId: space.branchScopeId,
                  scopePath: space.scopePath,
                  spaceId: d.spaceId,
                  status: "open",
                  direction: d.direction,
                  currency: d.currency,
                  currentMinor: d.currentMinor,
                  suggestedMinor: d.suggestedMinor,
                  changeBps: d.changeBps,
                  basis: {
                    from: d.basis.from,
                    to: d.basis.to,
                    offPeakAvailableMinutes: d.basis.offPeakAvailableMinutes,
                    offPeakUsedMinutes: d.basis.offPeakUsedMinutes,
                    offPeakUtilisationBps: d.basis.offPeakUtilisationBps,
                    quietWeekdays: [...d.basis.quietWeekdays],
                  },
                  note: n.note,
                  aiGenerated: n.ai,
                  profileVersion: d.profileVersion,
                  proposedMinor: null,
                  proposedBy: null,
                  proposedAt: null,
                  decidedBy: null,
                  decidedAt: null,
                  appliedProfileVersion: null,
                  expiresAt,
                  version: 1,
                  createdBy: actor,
                  createdAt: now,
                  updatedAt: now,
                }),
              ];
            });
            try {
              await em.flush();
            } catch (e) {
              // Someone proposed a price on one of these spaces while the suggestions were being made.
              if (e instanceof UniqueConstraintViolationException) throw stale();
              throw e;
            }
            return rows.map((row) => ({
              id: row.id,
              spaceId: row.spaceId,
              scopePath: row.scopePath,
            }));
          });
          for (const m of made) {
            const di = run.drafts.findIndex((x) => x.spaceId === m.spaceId);
            const d = run.drafts[di];
            if (!d) continue;
            await recordAudit(a, a.tenantID, {
              action: "price_suggestion.made",
              scopePath: m.scopePath,
              target: { type: "facility", id: m.spaceId },
              changes: [
                { field: "suggestionId", after: m.id, class: "internal" },
                { field: "direction", after: d.direction, class: "internal" },
                { field: "currentMinor", after: d.currentMinor, class: "internal" },
                { field: "suggestedMinor", after: d.suggestedMinor, class: "internal" },
                { field: "aiGenerated", after: notes[di]?.ai ?? false, class: "internal" },
              ],
              reason: supportReason(a),
              idempotencyKey: `${req.idempotencyKey}:${m.spaceId}`,
            });
          }
          const all = await resourcesOf();
          const fresh = made.length
            ? await withTenant(orm, a, (em) =>
                em.find(
                  PriceSuggestionRow,
                  { id: { $in: made.map((m) => m.id) } },
                  { orderBy: { createdAt: "desc" } },
                ),
              )
            : [];
          return {
            from: look.from,
            to: look.to,
            made: fresh.map((row) => suggestionWire(row, a, all, now)),
            skipped: run.skipped,
            aiGenerated: notes.some((n) => n.ai),
          };
        },
      );
    }),
);

// --- suggestions: one row and its moves ------------------------------------------------------------------------------

interface Loaded {
  row: PriceSuggestionRecord;
  status: ReturnType<typeof effectiveStatus>;
}

/** The suggestion, if the caller manages its space; else not_found (another academy's id answers the same). */
async function loadManaged(
  em: EntityManager,
  a: AuthData,
  suggestionId: string,
  now: Date,
): Promise<Loaded> {
  const row = await em.findOne(PriceSuggestionRow, { id: suggestionId });
  if (!row || !can(a, "facilities.manage", row.scopePath)) throw suggestionNotFound();
  return { row, status: effectiveStatus(row.status, row.expiresAt, now) };
}

export interface ProposePriceChangeRequest {
  idempotencyKey: string;
  suggestionId: string;
  /** The version the person saw. */
  version: number;
  /** The off-peak price per hour the person proposes, integer minor units (the suggested one, or their own). */
  priceMinor: number;
}

/** Propose an off-peak price from an open suggestion. Another manager must approve it before anything changes. */
export const proposePriceChange = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/space-money/suggestions/:suggestionId/propose",
  },
  async (req: ProposePriceChangeRequest): Promise<PriceSuggestionWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireSpaceMoneyOn(a);
      await moneyGate.requireModule("payments", a.tenantID);
      const all = await requireSpaceManager(a);
      refuseNonPerson(a);
      refuseSupportSession(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "proposePriceChange", req.idempotencyKey),
        async () => {
          const now = new Date();
          const actor = actorIdOf(a);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { row, status } = await loadManaged(em, a, req.suggestionId, now);
            requirePermission(a, "facilities.manage", row.scopePath);
            if (status === "expired") throw expired();
            if (status !== "open")
              throw wrongStatus("only an open suggestion takes a proposed price");
            if (row.version !== req.version) throw stale();
            const profile = await em.findOne(ProfileRow, { resourceId: row.spaceId });
            const pricing = profile?.pricing ?? null;
            if (
              !profile ||
              !pricing ||
              profile.version !== row.profileVersion ||
              pricing.hourlyMinor !== row.currentMinor ||
              pricing.currency !== row.currency
            )
              throw priceChanged();
            const problem = proposalProblem(
              req.priceMinor,
              row.currentMinor,
              pricing.peakHourlyMinor,
            );
            if (problem)
              throw coded.invalidArgument("facilities_price_change_price_invalid", problem);
            const n = await em.nativeUpdate(
              PriceSuggestionRow,
              { id: row.id, version: req.version, status: "open" },
              {
                status: "proposed",
                proposedMinor: req.priceMinor,
                proposedBy: actor,
                proposedAt: now,
                version: req.version + 1,
                updatedAt: now,
              },
            );
            if (n === 0) throw stale();
            const saved = await em.findOneOrFail(
              PriceSuggestionRow,
              { id: row.id },
              { refresh: true },
            );
            return { wire: suggestionWire(saved, a, all, now), row: saved };
          });
          await recordAudit(a, a.tenantID, {
            action: "price_change.proposed",
            scopePath: out.row.scopePath,
            target: { type: "facility", id: out.row.spaceId },
            changes: [
              { field: "suggestionId", after: out.row.id, class: "internal" },
              {
                field: "offPeakHourlyMinor",
                before: out.row.currentMinor,
                after: req.priceMinor,
                class: "internal",
              },
              { field: "version", after: out.row.version, class: "public" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out.wire;
        },
      );
    }),
);

export interface DecidePriceChangeRequest {
  idempotencyKey: string;
  suggestionId: string;
  /** The version the person saw. */
  version: number;
  /** The proposed price the person saw and approves, integer minor units: any other value is refused. */
  priceMinor: number;
}

/**
 * Approve a proposed off-peak price: a second manager (never the proposer, never inside a support session), exactly the
 * price proposed, on the space's profile the suggestion was made on. The space's price changes in this transaction.
 */
export const approvePriceChange = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/space-money/suggestions/:suggestionId/approve",
  },
  async (req: DecidePriceChangeRequest): Promise<PriceSuggestionWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireSpaceMoneyOn(a);
      await moneyGate.requireModule("payments", a.tenantID);
      const all = await requireSpaceManager(a);
      refuseNonPerson(a);
      refuseSupportSession(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "approvePriceChange", req.idempotencyKey),
        async () => {
          const now = new Date();
          const actor = actorIdOf(a);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            // The academy's facilities lock: the same one every booking and price write of the academy takes.
            await lock(em, a.tenantID);
            const { row, status } = await loadManaged(em, a, req.suggestionId, now);
            requirePermission(a, "facilities.manage", row.scopePath);
            if (status === "expired") throw expired();
            if (status !== "proposed")
              throw wrongStatus("only a proposed price change can be approved");
            if (row.version !== req.version) throw stale();
            const proposedMinor = row.proposedMinor ?? null;
            if (proposedMinor === null || proposedMinor !== req.priceMinor)
              throw coded.aborted(
                "facilities_price_change_mismatch",
                "the price you approve is not the price proposed: reload and check it",
              );
            const who = deciderProblem(actor, row.proposedBy ?? null, Boolean(a.actingFor));
            if (who === "self")
              throw coded.permissionDenied(
                "facilities_price_change_self_approval",
                "you proposed this price: another manager must approve it",
              );
            if (who === "support") refuseSupportSession(a);
            // The space as it is now: still there, and still managed by the approver where it sits today (it may
            // have moved to another branch since the suggestion was made).
            const space = all.find((r) => r.id === row.spaceId);
            if (!space || !can(a, "facilities.manage", space.scopePath)) throw suggestionNotFound();
            const profile = await em.findOne(ProfileRow, { resourceId: row.spaceId });
            const pricing = profile?.pricing ?? null;
            if (
              !profile ||
              !pricing ||
              profile.version !== row.profileVersion ||
              pricing.hourlyMinor !== row.currentMinor ||
              pricing.currency !== row.currency
            )
              throw priceChanged();
            const next = withOffPeakPrice(pricing, proposedMinor);
            const problem =
              proposalProblem(proposedMinor, row.currentMinor, pricing.peakHourlyMinor) ??
              validatePricing(next);
            if (problem)
              throw coded.invalidArgument("facilities_price_change_price_invalid", problem);
            const newProfileVersion = profile.version + 1;
            const p = await em.nativeUpdate(
              ProfileRow,
              { resourceId: row.spaceId, version: profile.version },
              { pricing: next, version: newProfileVersion, updatedAt: now },
            );
            if (p === 0) throw priceChanged();
            const n = await em.nativeUpdate(
              PriceSuggestionRow,
              { id: row.id, version: req.version, status: "proposed" },
              {
                status: "applied",
                decidedBy: actor,
                decidedAt: now,
                appliedProfileVersion: newProfileVersion,
                version: req.version + 1,
                updatedAt: now,
              },
            );
            if (n === 0) throw stale();
            const saved = await em.findOneOrFail(
              PriceSuggestionRow,
              { id: row.id },
              { refresh: true },
            );
            return { wire: suggestionWire(saved, a, all, now), row: saved, newProfileVersion };
          });
          await recordAudit(a, a.tenantID, {
            action: "price_change.applied",
            scopePath: out.row.scopePath,
            target: { type: "facility", id: out.row.spaceId },
            changes: [
              { field: "suggestionId", after: out.row.id, class: "internal" },
              {
                field: "offPeakHourlyMinor",
                before: out.row.currentMinor,
                after: req.priceMinor,
                class: "internal",
              },
              { field: "proposedBy", after: out.row.proposedBy ?? null, class: "internal" },
              { field: "profileVersion", after: out.newProfileVersion, class: "public" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, out.row.scopePath, "facility", out.row.spaceId, "update"),
            ),
          );
          return out.wire;
        },
      );
    }),
);

export interface ClosePriceSuggestionRequest {
  idempotencyKey: string;
  suggestionId: string;
  /** The version the person saw. */
  version: number;
}

/** Reject a proposed price: a second manager (never the proposer, never inside a support session). Nothing changes. */
export const rejectPriceChange = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/space-money/suggestions/:suggestionId/reject",
  },
  async (req: ClosePriceSuggestionRequest): Promise<PriceSuggestionWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireSpaceMoneyOn(a);
      await moneyGate.requireModule("payments", a.tenantID);
      const all = await requireSpaceManager(a);
      refuseNonPerson(a);
      refuseSupportSession(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "rejectPriceChange", req.idempotencyKey),
        async () => {
          const now = new Date();
          const actor = actorIdOf(a);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { row, status } = await loadManaged(em, a, req.suggestionId, now);
            requirePermission(a, "facilities.manage", row.scopePath);
            if (status === "expired") throw expired();
            if (status !== "proposed")
              throw wrongStatus("only a proposed price change can be rejected");
            if (row.version !== req.version) throw stale();
            const who = deciderProblem(actor, row.proposedBy ?? null, Boolean(a.actingFor));
            if (who === "self")
              throw coded.permissionDenied(
                "facilities_price_change_self_approval",
                "you proposed this price: withdraw it, or another manager decides",
              );
            if (who === "support") refuseSupportSession(a);
            const n = await em.nativeUpdate(
              PriceSuggestionRow,
              { id: row.id, version: req.version, status: "proposed" },
              {
                status: "rejected",
                decidedBy: actor,
                decidedAt: now,
                version: req.version + 1,
                updatedAt: now,
              },
            );
            if (n === 0) throw stale();
            const saved = await em.findOneOrFail(
              PriceSuggestionRow,
              { id: row.id },
              { refresh: true },
            );
            return { wire: suggestionWire(saved, a, all, now), row: saved };
          });
          await recordAudit(a, a.tenantID, {
            action: "price_change.rejected",
            scopePath: out.row.scopePath,
            target: { type: "facility", id: out.row.spaceId },
            changes: [
              { field: "suggestionId", after: out.row.id, class: "internal" },
              { field: "proposedMinor", after: out.row.proposedMinor ?? null, class: "internal" },
              { field: "proposedBy", after: out.row.proposedBy ?? null, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out.wire;
        },
      );
    }),
);

/** Withdraw your own proposed price (the proposer only). Nothing changes; the next run may suggest again. */
export const withdrawPriceChange = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/space-money/suggestions/:suggestionId/withdraw",
  },
  async (req: ClosePriceSuggestionRequest): Promise<PriceSuggestionWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireSpaceMoneyOn(a);
      await moneyGate.requireModule("payments", a.tenantID);
      const all = await requireSpaceManager(a);
      refuseNonPerson(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "withdrawPriceChange", req.idempotencyKey),
        async () => {
          const now = new Date();
          const actor = actorIdOf(a);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { row, status } = await loadManaged(em, a, req.suggestionId, now);
            requirePermission(a, "facilities.manage", row.scopePath);
            if (status === "expired") throw expired();
            if (status !== "proposed")
              throw wrongStatus("only a proposed price change can be withdrawn");
            if (row.version !== req.version) throw stale();
            if ((row.proposedBy ?? null) !== actor)
              throw coded.permissionDenied(
                "facilities_price_change_not_proposer",
                "only the person who proposed this price can withdraw it",
              );
            const n = await em.nativeUpdate(
              PriceSuggestionRow,
              { id: row.id, version: req.version, status: "proposed", proposedBy: actor },
              {
                status: "withdrawn",
                decidedBy: actor,
                decidedAt: now,
                version: req.version + 1,
                updatedAt: now,
              },
            );
            if (n === 0) throw stale();
            const saved = await em.findOneOrFail(
              PriceSuggestionRow,
              { id: row.id },
              { refresh: true },
            );
            return { wire: suggestionWire(saved, a, all, now), row: saved };
          });
          await recordAudit(a, a.tenantID, {
            action: "price_change.withdrawn",
            scopePath: out.row.scopePath,
            target: { type: "facility", id: out.row.spaceId },
            changes: [{ field: "suggestionId", after: out.row.id, class: "internal" }],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out.wire;
        },
      );
    }),
);

/** Dismiss an open suggestion nobody proposed a price for. Nothing changes. */
export const dismissPriceSuggestion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/space-money/suggestions/:suggestionId/dismiss",
  },
  async (req: ClosePriceSuggestionRequest): Promise<PriceSuggestionWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireSpaceMoneyOn(a);
      await moneyGate.requireModule("payments", a.tenantID);
      const all = await requireSpaceManager(a);
      refuseNonPerson(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "dismissPriceSuggestion", req.idempotencyKey),
        async () => {
          const now = new Date();
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { row, status } = await loadManaged(em, a, req.suggestionId, now);
            requirePermission(a, "facilities.manage", row.scopePath);
            if (status === "expired") throw expired();
            if (status !== "open") throw wrongStatus("only an open suggestion can be dismissed");
            if (row.version !== req.version) throw stale();
            const n = await em.nativeUpdate(
              PriceSuggestionRow,
              { id: row.id, version: req.version, status: "open" },
              { status: "dismissed", version: req.version + 1, updatedAt: now },
            );
            if (n === 0) throw stale();
            const saved = await em.findOneOrFail(
              PriceSuggestionRow,
              { id: row.id },
              { refresh: true },
            );
            return { wire: suggestionWire(saved, a, all, now), row: saved };
          });
          await recordAudit(a, a.tenantID, {
            action: "price_suggestion.dismissed",
            scopePath: out.row.scopePath,
            target: { type: "facility", id: out.row.spaceId },
            changes: [{ field: "suggestionId", after: out.row.id, class: "internal" }],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out.wire;
        },
      );
    }),
);
