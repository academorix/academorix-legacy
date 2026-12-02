import { newPublicId, withGlobal } from "@academorix/db";
import type { CatalogueBook } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import {
  addChange,
  operatorToRead,
  operatorToWrite,
  reasonOf,
  trail,
  type Operator,
} from "../../site_control/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import {
  CODE_BOOK_VERSION,
  MIN_NOTICE_DAYS,
  PRICE_TIME_ZONE,
  SUBSCRIBERS_KEEP,
  earliestEffectiveDate,
  effectiveDateProblem,
  publishChecks,
  cloneBook,
  codeBookJson,
  diffBooks,
  setLeaf,
  stripeDryRun,
  structureProblems,
  validateBook,
  versionInForce,
  versionShownState,
  type KeyChange,
  type PublishCheck,
  type StripeDryRun,
} from "../functions/catalogue-rule.function";
import { codeCatalogue, fromRecordOn, recordInForce } from "../services/catalogue-resolver.service";
import {
  CatalogueVersionRow,
  ChangeRow,
  type CatalogueVersionEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { changeWire, type ChangeWire } from "../../promotions/actions/promotions.action";

/*
 * The versioned price catalogue, operator side (owner, 15 Nov 2026: built before Oryx, behind the one
 * flag `billing.catalogue.fromRecord`). Reads: every operator. Writes: roster capability `website`;
 * step-up (a fresh second factor) on approve, schedule and cancel; approval from a DIFFERENT operator
 * than the submitter.
 *
 *   draft -> submitted -> approved -> scheduled(effective_at) -> current -> superseded, plus
 *   rejected(reason). Stored states: draft, submitted, rejected, approved, scheduled. "current" and
 *   "superseded" are derived from the clock (`versionShownState`): the scheduled version with the
 *   latest effective date not after now is current.
 *
 * Nothing here calls Stripe. `stripe-dry-run` reports what `stripeCatalogueObjects` would create.
 * Version 1 is imported by an explicit operator action (`POST .../import`), never silently.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const CONTENT_MAX_BYTES = 400_000;
const MAX_SET_KEYS = 200;
const FIELD_NAMES_MAX = 100;

export interface VersionWire {
  version: number;
  /** The stored state. */
  state: string;
  /** What it is doing now: scheduled, current and superseded are derived from the clock. */
  shownState: string;
  basedOn: number | null;
  note: string | null;
  effectiveAt: string | null;
  rejectionReason: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  scheduledBy: string | null;
  scheduledAt: string | null;
  /** The viewer may approve it now (holds `website`, it is submitted, and they did not submit it). */
  canApprove: boolean;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const uid = (v: unknown) => (v ? (v as string) : null);

const timing = (r: CatalogueVersionEntity) => ({
  version: r.version,
  state: r.state,
  effectiveAt: r.effectiveAt ?? null,
});

function wire(
  r: CatalogueVersionEntity,
  all: readonly CatalogueVersionEntity[],
  viewer: Operator,
  now: Date,
): VersionWire {
  return {
    version: r.version,
    state: r.state,
    shownState: versionShownState(timing(r), all.map(timing), now),
    basedOn: r.basedOn ?? null,
    note: r.note ?? null,
    effectiveAt: iso(r.effectiveAt),
    rejectionReason: r.rejectionReason ?? null,
    createdBy: r.createdBy as string,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    submittedBy: uid(r.submittedBy),
    submittedAt: iso(r.submittedAt),
    approvedBy: uid(r.approvedBy),
    approvedAt: iso(r.approvedAt),
    scheduledBy: uid(r.scheduledBy),
    scheduledAt: iso(r.scheduledAt),
    canApprove: viewer.canEdit && r.state === "submitted" && uid(r.submittedBy) !== viewer.userId,
  };
}

const invalid = (
  code: "website_catalogue_invalid" | "website_catalogue_blocked",
  problems: string[],
) =>
  coded.invalidArgument(
    code,
    `${problems.slice(0, 5).join("; ")}${problems.length > 5 ? `; and ${problems.length - 5} more` : ""}`,
  );

async function find(em: EntityManager, version: number): Promise<CatalogueVersionEntity> {
  const r = Number.isInteger(version) ? await em.findOne(CatalogueVersionRow, { version }) : null;
  if (!r) throw coded.notFound("website_not_found", "catalogue version not found");
  return r;
}

const asVersion = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1)
    throw coded.notFound("website_not_found", "catalogue version not found");
  return n;
};

const stateError = (message: string) =>
  coded.failedPrecondition("website_catalogue_state", message);

/** The version in force from the record right now (regardless of the flag), or null. */
function currentOf(
  all: readonly CatalogueVersionEntity[],
  now: Date,
): CatalogueVersionEntity | null {
  const cur = versionInForce(all.map(timing), now);
  return cur ? (all.find((r) => r.version === cur.version) ?? null) : null;
}

// --- overview ------------------------------------------------------------------------------------

export interface CatalogueOverview {
  /** The one flag: OFF = billing, Stripe and the public catalogue read the code price book. */
  flagOn: boolean;
  /** What is read right now (by the public endpoint, the promotions' placeholders and, once rewired, billing). */
  inForce: { source: "code" | "record"; version: number; effectiveAt: string | null };
  /** The version the code price book is (its Stripe lookup keys carry it). */
  codeVersion: number;
  /** False until an operator imports version 1 from the code book. */
  imported: boolean;
  /** The current record version (the one that would be read with the flag on), or null. */
  currentVersion: number | null;
  versions: VersionWire[];
  /** Prices change at 00:00 on the 1st of a month in this zone. */
  timeZone: string;
  minNoticeDays: number;
  /** The earliest date the editor may offer (a 1st of a month, 30 days or more away). */
  earliestEffectiveAt: string;
  /** What current subscribers keep when a version takes effect. */
  subscribersKeep: string[];
  canEdit: boolean;
}

export const websiteCatalogue = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/website/operator/catalogue" },
  async (): Promise<CatalogueOverview> =>
    guard(async () => {
      const o = await operatorToRead();
      const now = new Date();
      const [flagOn, rows] = await Promise.all([
        fromRecordOn(),
        withGlobal(await getOrm(), (em) =>
          em.find(CatalogueVersionRow, {}, { orderBy: { version: "desc" } }),
        ),
      ]);
      const cur = currentOf(rows, now);
      const active =
        flagOn && cur
          ? { source: "record" as const, version: cur.version, effectiveAt: iso(cur.effectiveAt) }
          : { source: "code" as const, version: CODE_BOOK_VERSION, effectiveAt: null };
      return {
        flagOn,
        inForce: active,
        codeVersion: CODE_BOOK_VERSION,
        imported: rows.length > 0,
        currentVersion: cur?.version ?? null,
        versions: rows.map((r) => wire(r, rows, o, now)),
        timeZone: PRICE_TIME_ZONE,
        minNoticeDays: MIN_NOTICE_DAYS,
        earliestEffectiveAt: earliestEffectiveDate(now).toISOString(),
        subscribersKeep: [...SUBSCRIBERS_KEEP],
        canEdit: o.canEdit,
      };
    }),
);

export interface VersionDetail {
  version: VersionWire;
  content: unknown;
  /** Blocking problems right now (empty = it could be submitted). */
  problems: string[];
}

export const websiteCatalogueVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/catalogue/versions/:version",
  },
  async (req: { version: number }): Promise<VersionDetail> =>
    guard(async () => {
      const o = await operatorToRead();
      const now = new Date();
      return withGlobal(await getOrm(), async (em) => {
        const r = await find(em, asVersion(req.version));
        return {
          version: wire(r, await em.find(CatalogueVersionRow, {}), o, now),
          content: r.content,
          problems: validateBook(r.content, now),
        };
      });
    }),
);

// --- import / create / update --------------------------------------------------------------------

function newRow(
  em: EntityManager,
  o: Operator,
  version: number,
  content: unknown,
  basedOn: number | null,
  note: string | null,
  now: Date,
): CatalogueVersionEntity {
  return em.create(CatalogueVersionRow, {
    id: newPublicId("catalogueVersion") as never,
    version,
    state: "draft",
    content,
    basedOn,
    note,
    effectiveAt: null,
    rejectionReason: null,
    createdBy: o.userId as never,
    createdAt: now,
    updatedAt: now,
    submittedBy: null,
    submittedAt: null,
    approvedBy: null,
    approvedAt: null,
    scheduledBy: null,
    scheduledAt: null,
  } as never) as CatalogueVersionEntity;
}

const cleanNote = (n: string | null | undefined): string | null => {
  const t = (n ?? "").trim();
  if (t.length > 500)
    throw coded.invalidArgument("website_catalogue_invalid", "note is at most 500 characters");
  return t || null;
};

/** Version 1 from the code price book (`pricing-catalogue.ts`), as a draft. Explicit; once. */
export const importWebsiteCatalogue = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/catalogue/import",
  },
  async (req: Idem & { note?: string }): Promise<VersionWire> =>
    guard(async () => {
      const o = await operatorToWrite();
      const note = cleanNote(req.note);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `importWebsiteCatalogue:${o.userId}`,
          key: req.idempotencyKey,
        },
        async () =>
          withGlobal(await getOrm(), async (em) => {
            if ((await em.count(CatalogueVersionRow, {})) > 0)
              throw stateError(
                "The price book was already imported as version 1. Create a draft from the current version instead.",
              );
            const now = new Date();
            const r = newRow(
              em,
              o,
              1,
              codeBookJson(),
              null,
              note ?? "Imported from the price book in code",
              now,
            );
            addChange(em, o.userId, {
              subject: "catalogue",
              key: "1",
              id: r.id as string,
              action: "imported",
              to: "draft",
              version: 1,
            });
            await em.flush();
            await trail(o, {
              subject: "catalogue",
              key: "1",
              action: "imported",
              to: "draft",
              version: 1,
            });
            return wire(r, [r], o, now);
          }),
      );
    }),
);

/** A new draft from the current version (or from `basedOn`). One open draft at a time. */
export const createWebsiteCatalogueVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/catalogue/versions",
  },
  async (req: Idem & { basedOn?: number; note?: string }): Promise<VersionWire> =>
    guard(async () => {
      const o = await operatorToWrite();
      const note = cleanNote(req.note);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `createWebsiteCatalogueVersion:${o.userId}`,
          key: req.idempotencyKey,
        },
        async () =>
          withGlobal(await getOrm(), async (em) => {
            // idem-sweep: checked. The operator is authorised above; the not-found is the version's
            // own existence.
            const all = await em.find(CatalogueVersionRow, {});
            if (all.length === 0)
              throw coded.failedPrecondition(
                "website_catalogue_not_imported",
                "No catalogue version exists yet. Import version 1 from the price book in code first.",
              );
            const now = new Date();
            const open = all.find((r) => ["draft", "submitted", "rejected"].includes(r.state));
            if (open)
              throw stateError(
                `Version ${open.version} is still ${open.state}. Finish or reject it before starting another.`,
              );
            const base =
              req.basedOn !== undefined
                ? all.find((r) => r.version === asVersion(req.basedOn))
                : currentOf(all, now);
            if (!base)
              throw req.basedOn !== undefined
                ? coded.notFound("website_not_found", "catalogue version not found")
                : coded.failedPrecondition(
                    "website_catalogue_not_imported",
                    "No version is current yet. Approve and schedule version 1 first, or choose one with basedOn.",
                  );
            const version = all.reduce((m, r) => Math.max(m, r.version), 0) + 1;
            const r = newRow(
              em,
              o,
              version,
              cloneBook(base.content as CatalogueBook),
              base.version,
              note,
              now,
            );
            addChange(em, o.userId, {
              subject: "catalogue",
              key: String(version),
              id: r.id as string,
              action: "created",
              to: "draft",
              version,
            });
            await em.flush();
            await trail(o, {
              subject: "catalogue",
              key: String(version),
              action: "created",
              to: "draft",
              version,
            });
            return wire(r, [...all, r], o, now);
          }),
      );
    }),
);

export interface VersionUpdate {
  version: number;
  note?: string | null;
  /** Replace the whole catalogue (the shape of the public catalogue's source: plans, addOns, packs, meters, trial, foundingOffers). */
  content?: unknown;
  /** Change existing values by dotted key, e.g. `{ "addOns.ads_connector.perPlan.pro.amount.AED": 9900 }`. */
  set?: Record<string, unknown>;
}

export interface VersionUpdateResult {
  version: VersionWire;
  /** Changed keys against what the draft held before this edit. */
  changedKeys: string[];
  /** Blocking problems of the draft now (an edit never fails on them; submit does). */
  problems: string[];
}

export const updateWebsiteCatalogueVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/website/operator/catalogue/versions/:version",
  },
  async (req: Idem & VersionUpdate): Promise<VersionUpdateResult> =>
    guard(async () => {
      const o = await operatorToWrite();
      const n = asVersion(req.version);
      if (req.content === undefined && req.set === undefined && req.note === undefined)
        throw coded.invalidArgument("website_catalogue_invalid", "send content, set or note");
      if (req.content !== undefined && req.set !== undefined)
        throw coded.invalidArgument("website_catalogue_invalid", "send content or set, not both");
      if (req.set && Object.keys(req.set).length > MAX_SET_KEYS)
        throw coded.invalidArgument(
          "website_catalogue_invalid",
          `set takes at most ${MAX_SET_KEYS} keys`,
        );
      const note = req.note === undefined ? undefined : cleanNote(req.note);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `updateWebsiteCatalogueVersion:${o.userId}:${n}`,
          key: req.idempotencyKey,
        },
        async () =>
          withGlobal(await getOrm(), async (em) => {
            const r = await find(em, n);
            if (!["draft", "rejected"].includes(r.state))
              throw stateError(
                r.state === "submitted"
                  ? "This version is waiting for approval. Reject it before editing."
                  : `Version ${n} is ${r.state}; only a draft can be edited. Create a new draft from the current version.`,
              );
            const before = cloneBook(r.content as CatalogueBook);
            let after: CatalogueBook = before;
            if (req.content !== undefined) {
              if (JSON.stringify(req.content).length > CONTENT_MAX_BYTES)
                throw coded.invalidArgument(
                  "website_catalogue_invalid",
                  "the catalogue is too large",
                );
              const s = structureProblems(req.content);
              if (s.length) throw invalid("website_catalogue_invalid", s);
              after = cloneBook(req.content as CatalogueBook);
            } else if (req.set) {
              after = cloneBook(before);
              const problems = Object.entries(req.set).flatMap(([k, v]) => {
                const p = setLeaf(after, k, v);
                return p ? [p] : [];
              });
              if (problems.length) throw invalid("website_catalogue_invalid", problems);
              const s = structureProblems(after);
              if (s.length) throw invalid("website_catalogue_invalid", s);
            }
            const changes = diffBooks(before, after);
            const from = r.state;
            if (changes.length) r.content = after as never;
            if (note !== undefined) r.note = note;
            if (r.state === "rejected") r.state = "draft";
            r.updatedAt = new Date();
            const fields = [
              ...changes.map((c) => c.key),
              ...(note !== undefined ? ["note"] : []),
            ].slice(0, FIELD_NAMES_MAX);
            addChange(em, o.userId, {
              subject: "catalogue",
              key: String(n),
              id: r.id as string,
              action: "edited",
              from,
              to: r.state,
              fields,
              version: n,
            });
            await em.flush();
            await trail(o, {
              subject: "catalogue",
              key: String(n),
              action: "edited",
              to: r.state,
              fields,
              version: n,
            });
            return {
              version: wire(r, await em.find(CatalogueVersionRow, {}), o, new Date()),
              changedKeys: changes.map((c) => c.key),
              problems: validateBook(r.content, new Date()),
            };
          }),
      );
    }),
);

// --- diff / validate / dry run -------------------------------------------------------------------

export interface DiffResult {
  version: number;
  against: { version: number; source: "record" | "code" };
  changes: KeyChange[];
}

/** The book a version is compared with: `against` (a stored version), else its base, else the one in force, else the code book. */
async function comparison(
  em: EntityManager,
  r: CatalogueVersionEntity,
  against: number | undefined,
  now: Date,
): Promise<{ version: number; source: "record" | "code"; book: CatalogueBook }> {
  const all = await em.find(CatalogueVersionRow, {});
  const pick =
    against !== undefined
      ? all.find((x) => x.version === asVersion(against))
      : (all.find((x) => x.version === r.basedOn) ?? currentOf(all, now));
  if (against !== undefined && !pick)
    throw coded.notFound("website_not_found", "catalogue version not found");
  if (pick && pick.version !== r.version)
    return { version: pick.version, source: "record", book: pick.content as CatalogueBook };
  return { version: CODE_BOOK_VERSION, source: "code", book: codeCatalogue().book };
}

export const websiteCatalogueDiff = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/catalogue/versions/:version/diff",
  },
  async (req: { version: number; against?: Query<number> }): Promise<DiffResult> =>
    guard(async () => {
      await operatorToRead();
      return withGlobal(await getOrm(), async (em) => {
        const r = await find(em, asVersion(req.version));
        const base = await comparison(
          em,
          r,
          req.against === undefined ? undefined : Number(req.against),
          new Date(),
        );
        return {
          version: r.version,
          against: { version: base.version, source: base.source },
          changes: diffBooks(base.book, r.content),
        };
      });
    }),
);

export interface VersionChecks {
  version: number;
  /** The six publish checks, in the order the board shows them. */
  checks: PublishCheck[];
  /** All six pass: the version can be scheduled (a date still has to be chosen if it has none). */
  canPublish: boolean;
  /** The date the checks were judged on: the one asked for, else the version's own. */
  effectiveAt: string | null;
  subscribersKeep: string[];
}

/** The six publish checks. Send `effectiveAt` to judge a date before choosing it. */
export const websiteCatalogueChecks = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/catalogue/versions/:version/checks",
  },
  async (req: { version: number; effectiveAt?: Query<string> }): Promise<VersionChecks> =>
    guard(async () => {
      await operatorToRead();
      const asked = req.effectiveAt ? new Date(req.effectiveAt) : null;
      if (asked && Number.isNaN(asked.getTime()))
        throw coded.invalidArgument(
          "website_catalogue_invalid",
          "effectiveAt is not a date; use ISO format like 2027-01-01T00:00:00+04:00",
        );
      return withGlobal(await getOrm(), async (em) => {
        const r = await find(em, asVersion(req.version));
        const effectiveAt = asked ?? r.effectiveAt ?? null;
        const checks = publishChecks({
          book: r.content,
          version: r.version,
          effectiveAt,
          submittedBy: uid(r.submittedBy),
          approvedBy: uid(r.approvedBy),
          state: r.state,
        });
        return {
          version: r.version,
          checks,
          canPublish: checks.every((c) => c.ok),
          effectiveAt: iso(effectiveAt),
          subscribersKeep: [...SUBSCRIBERS_KEEP],
        };
      });
    }),
);

export const websiteCatalogueValidate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/catalogue/versions/:version/validate",
  },
  async (req: { version: number }): Promise<{ version: number; ok: boolean; problems: string[] }> =>
    guard(async () => {
      await operatorToRead();
      return withGlobal(await getOrm(), async (em) => {
        const r = await find(em, asVersion(req.version));
        const problems = validateBook(r.content, new Date());
        return { version: r.version, ok: problems.length === 0, problems };
      });
    }),
);

/**
 * What the Stripe catalogue sync WOULD do for this version: a report only. Nothing calls Stripe.
 * The real sync would run `stripeCatalogueObjects(book, version)` for the approved book and create
 * what this lists as `create` through the billing provider (`services/platform/tenancy/src/modules/billing/services/billing-provider.service.ts`,
 * the price-by-lookup-key creation next to `priceLookupKey`); `reuse` keeps the previous price.
 */
export const websiteCatalogueStripeDryRun = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/catalogue/versions/:version/stripe-dry-run",
  },
  async (req: { version: number }): Promise<StripeDryRun> =>
    guard(async () => {
      await operatorToRead();
      return withGlobal(await getOrm(), async (em) => {
        const r = await find(em, asVersion(req.version));
        const problems = structureProblems(r.content);
        if (problems.length) throw invalid("website_catalogue_invalid", problems);
        const all = await em.find(CatalogueVersionRow, {});
        const now = new Date();
        const prevRow = all.find((x) => x.version === r.basedOn) ?? currentOf(all, now);
        const previous =
          prevRow && prevRow.version !== r.version
            ? {
                book: prevRow.content as CatalogueBook,
                version: prevRow.version,
                source: "record" as const,
              }
            : { book: codeCatalogue().book, version: CODE_BOOK_VERSION, source: "code" as const };
        return stripeDryRun(r.content as CatalogueBook, r.version, previous);
      });
    }),
);

// --- the state machine ---------------------------------------------------------------------------

type Action = "submit" | "approve" | "reject" | "schedule" | "cancel";

const FROM: Record<Action, string[]> = {
  submit: ["draft"],
  approve: ["submitted"],
  reject: ["submitted"],
  schedule: ["approved"],
  cancel: ["scheduled"],
};
const TO: Record<Action, string> = {
  submit: "submitted",
  approve: "approved",
  reject: "rejected",
  schedule: "scheduled",
  cancel: "approved",
};

async function transition(
  action: Action,
  req: Idem & { version: number; reason?: string; effectiveAt?: string },
  opts: { stepUp: boolean; reason: boolean },
): Promise<VersionWire> {
  const o = await operatorToWrite({ stepUp: opts.stepUp });
  const n = asVersion(req.version);
  const reason = opts.reason ? reasonOf(req.reason) : null;
  // Authorise before the helper (C-37): a replay never runs the callback. The two-operator rule:
  // the one who submitted a version never approves it.
  const submitter =
    action === "approve"
      ? await withGlobal(
          await getOrm(),
          async (em) => (await find(em, n)).submittedBy as string | null,
        )
      : null;
  if (action === "approve" && submitter === o.userId)
    throw coded.permissionDenied(
      "website_second_operator_needed",
      "A different operator must approve this: you submitted it. Ask a colleague with the website capability.",
    );
  return idempotent(
    idempotencyStore,
    {
      tenant: null,
      actor: o.userId,
      op: `${action}CatalogueVersion:${o.userId}:${n}`,
      key: req.idempotencyKey,
    },
    async () =>
      withGlobal(await getOrm(), async (em) => {
        const r = await find(em, n);
        const now = new Date();
        if (!FROM[action].includes(r.state))
          throw stateError(
            `Version ${n} is ${r.state}; it must be ${FROM[action].join(" or ")} to ${action}.`,
          );
        if (action === "submit" || action === "approve" || action === "schedule") {
          // The same checks the code has, judged again at each step (the price book may have moved).
          const problems = validateBook(r.content, now);
          if (problems.length) throw invalid("website_catalogue_blocked", problems);
        }
        if (action === "submit") {
          r.submittedBy = o.userId as never;
          r.submittedAt = now;
        }
        if (action === "approve") {
          // Checked above; a version submitted again since then is judged again.
          if ((r.submittedBy as string | null) !== submitter)
            throw stateError(`Version ${n} was submitted again. Reload it before you approve.`);
          r.approvedBy = o.userId as never;
          r.approvedAt = now;
        }
        if (action === "reject") r.rejectionReason = reason;
        if (action === "schedule") {
          const at = new Date(req.effectiveAt ?? "");
          if (!req.effectiveAt || Number.isNaN(at.getTime()))
            throw coded.invalidArgument(
              "website_catalogue_invalid",
              "effectiveAt is required; use ISO format like 2027-01-01T00:00:00+04:00",
            );
          const dateProblem = effectiveDateProblem(at, now);
          if (dateProblem) throw coded.invalidArgument("website_catalogue_invalid", dateProblem);
          const latest = (
            await em.find(CatalogueVersionRow, { state: "scheduled" })
          ).reduce<Date | null>(
            (m, x) => (x.effectiveAt && (!m || x.effectiveAt > m) ? x.effectiveAt : m),
            null,
          );
          if (latest && at <= latest)
            throw coded.failedPrecondition(
              "website_catalogue_state",
              `A later version already takes effect at ${latest.toISOString()}. Choose a date after it, or cancel that one.`,
            );
          r.effectiveAt = at;
          r.scheduledBy = o.userId as never;
          r.scheduledAt = now;
        }
        if (action === "cancel") {
          if (!r.effectiveAt || r.effectiveAt <= now)
            throw stateError(
              `Version ${n} already took effect (${iso(r.effectiveAt)}); it can only be replaced by a newer version.`,
            );
          r.effectiveAt = null;
          r.scheduledBy = null;
          r.scheduledAt = null;
        }
        const from = r.state;
        r.state = TO[action];
        r.updatedAt = now;
        addChange(em, o.userId, {
          subject: "catalogue",
          key: String(n),
          id: r.id as string,
          action,
          from,
          to: r.state,
          version: n,
          reason,
        });
        await em.flush();
        await trail(o, {
          subject: "catalogue",
          key: String(n),
          action,
          from,
          to: r.state,
          version: n,
        });
        return wire(r, await em.find(CatalogueVersionRow, {}), o, now);
      }),
  );
}

export const submitWebsiteCatalogueVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/catalogue/versions/:version/submit",
  },
  async (req: Idem & { version: number }): Promise<VersionWire> =>
    guard(() => transition("submit", req, { stepUp: false, reason: false })),
);
export const approveWebsiteCatalogueVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/catalogue/versions/:version/approve",
  },
  async (req: Idem & { version: number; reason: string }): Promise<VersionWire> =>
    guard(() => transition("approve", req, { stepUp: true, reason: true })),
);
export const rejectWebsiteCatalogueVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/catalogue/versions/:version/reject",
  },
  async (req: Idem & { version: number; reason: string }): Promise<VersionWire> =>
    guard(() => transition("reject", req, { stepUp: false, reason: true })),
);
export const scheduleWebsiteCatalogueVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/catalogue/versions/:version/schedule",
  },
  async (
    req: Idem & { version: number; effectiveAt: string; reason: string },
  ): Promise<VersionWire> =>
    guard(() => transition("schedule", req, { stepUp: true, reason: true })),
);
export const cancelWebsiteCatalogueSchedule = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/catalogue/versions/:version/cancel",
  },
  async (req: Idem & { version: number; reason: string }): Promise<VersionWire> =>
    guard(() => transition("cancel", req, { stepUp: true, reason: true })),
);

export const websiteCatalogueHistory = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/catalogue/history",
  },
  async (req: { version?: Query<number> }): Promise<{ changes: ChangeWire[] }> =>
    guard(async () => {
      await operatorToRead();
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(
          ChangeRow,
          {
            subject: "catalogue",
            ...(req.version !== undefined ? { subjectKey: String(asVersion(req.version)) } : {}),
          },
          { orderBy: { at: "desc" }, limit: 500 },
        ),
      );
      return { changes: rows.map(changeWire) };
    }),
);

/** Re-exported for tests: the record version in force at a time (the resolver's own read). */
export { recordInForce };
