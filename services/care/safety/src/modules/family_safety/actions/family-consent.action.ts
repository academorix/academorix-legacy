import {
  FAMILY_CONSENT_DOCUMENTS,
  FAMILY_CONSENT_FEATURES,
  FAMILY_CONSENT_KIND,
  FAMILY_CONSENT_LOCATIONS,
  FAMILY_CONSENT_VERSION,
  familyConsentBlocks,
  familyConsentGrantCurrent,
  familyConsentUnlocked,
  guardianFamilyConsent,
  isFamilyConsentChannel,
  latestFamilyConsentBy,
  type FamilyConsentChannel,
  type FamilyConsentEntry,
} from "@academorix/domain";
import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { assertDemoSeedAllowed } from "#lib/seed/tenant-data";
import { recordAudit } from "../../safety/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  ageOf,
  athletesById,
  childIdsOf,
  consoleCovers,
  fullName,
  guardiansOf,
  isAthleteOwnLogin,
  rememberCaller,
  rememberTenant,
  userNames,
  type Caller,
  type Em,
} from "../../read_model/services/core.service";
import { AthleteRow, ConsentRow, type Athlete } from "../../../database/entities/entities";
import { consentChanged } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { familyConsentEntries } from "../../read_model/functions/views.function";
import type {
  FamilyConsentReportRowWire,
  FamilyConsentReportWire,
  FamilyConsentStatusWire,
} from "../../safety/functions/wire.function";
import { gate } from "../../safety/functions/gate";
import { callerName } from "../../safety/functions/caller-name";

/*
 * First-use family consent (owner decision of 27 Nov 2026, FIG-88; domain safety/family-consent.ts).
 * Every parent or guardian gives it once, before anything else, in the mobile app or the console.
 * It is recorded in the family consent ledger (`consents`, kind `data_processing`): one row per
 * child under 18, by the guardian, with the version and the channel. Never the text, and never a
 * child's name in an answer, an audit line or an event.
 *
 * The tenant and the guardian come from the session (tenantCaller), never from the request: a
 * guardian answers for their own children in the academy they are signed in to, and only reads
 * their own state. Console staff read every family's state, read-only, with the same permission
 * that opens the Consent Centre report (`console.access`, scoped by the child's node).
 *
 * The server-side gate (video analysis, Academorix AI on a child, wearables) reads
 * `familyConsentUnlocked` in internal.ts (`aiConsents`, `videoConsents`, `skillsConsents`,
 * `familyConsents`); this file only records and reports.
 */

const write = <T>(a: Caller, op: string, key: string | undefined, fn: (em: Em) => Promise<T>) =>
  idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key },
    async () => {
      // Committed before the write's transaction opens (core.ts `rememberTenant`).
      await rememberTenant(a.tenantID);
      return withTenant(await getOrm(), a, fn);
    },
  );

const read = async <T>(a: Caller, fn: (em: Em) => Promise<T>) => withTenant(await getOrm(), a, fn);

const isChild = (x: Pick<Athlete, "dateOfBirth">) => !(ageOf(x) >= 18);

/** The caller's children under 18 in this academy (an unknown age counts as a child). */
async function childrenOf(em: Em, userId: string): Promise<Athlete[]> {
  const kids = await athletesById(em, [...(await childIdsOf(em, userId))]);
  return [...kids.values()]
    .filter((x) => x.status !== "archived" && isChild(x))
    .sort((p, q) => (p.id as string).localeCompare(q.id as string));
}

function statusWire(
  a: Caller,
  childIds: readonly string[],
  entries: readonly FamilyConsentEntry[],
): FamilyConsentStatusWire {
  const g = guardianFamilyConsent(entries, a.userID, childIds);
  return {
    version: FAMILY_CONSENT_VERSION,
    state: g.state,
    blocking: familyConsentBlocks(g.state),
    canRecord: a.tenantReadOnly !== true,
    given: g.given,
    documents: FAMILY_CONSENT_DOCUMENTS.map((d) => ({ ...d })),
    locations: {
      storage: { ...FAMILY_CONSENT_LOCATIONS.storage },
      ai: [...FAMILY_CONSENT_LOCATIONS.ai],
      video: [...FAMILY_CONSENT_LOCATIONS.video],
    },
    features: [...FAMILY_CONSENT_FEATURES],
    children: childIds.map((id) => ({
      athleteId: id,
      unlocked: familyConsentUnlocked(entries, id),
      pending: g.pending.includes(id),
    })),
  };
}

async function statusOf(em: Em, a: Caller): Promise<FamilyConsentStatusWire> {
  const ids = (await childrenOf(em, a.userID)).map((x) => x.id as string);
  return statusWire(a, ids, await familyConsentEntries(em, ids));
}

/** One ledger row and its audit line (who, when, version, channel; never the text or a name). */
async function decide(
  em: Em,
  a: Caller,
  x: Athlete,
  granted: boolean,
  before: FamilyConsentEntry | null,
  channel: FamilyConsentChannel,
  at: Date,
  idempotencyKey: string | undefined,
): Promise<void> {
  em.create(ConsentRow, {
    id: newPublicId("consentEntry") as never,
    tenantId: a.tenantID as never,
    athleteId: x.id as never,
    kind: FAMILY_CONSENT_KIND,
    granted,
    byUser: a.userID as never,
    byName: await callerName(a),
    at,
    note: null,
    textVersion: FAMILY_CONSENT_VERSION,
    channel,
  });
  await em.flush();
  await recordAudit(a, a.tenantID, {
    action: "consent.changed",
    scopePath: x.scopePath,
    target: { type: "consent", id: x.id as string, label: FAMILY_CONSENT_KIND, athleteId: x.id },
    changes: [
      {
        field: FAMILY_CONSENT_KIND,
        before: before?.granted ?? false,
        after: granted,
        class: "internal",
      },
      {
        field: "textVersion",
        before: before?.textVersion ?? null,
        after: FAMILY_CONSENT_VERSION,
        class: "public",
      },
      { field: "channel", before: before?.channel ?? null, after: channel, class: "public" },
    ],
    idempotencyKey: idempotencyKey ?? null,
  });
}

/**
 * Consent is the guardian's own act (CTO ruling of 28 Nov 2026): inside a support session (an
 * operator acting as the guardian, `actingFor`) giving or withdrawing it is refused before anything
 * is read or written, whoever holds the session. Reading the state stays allowed.
 */
function refuseSupportSession(a: Caller): void {
  if (a.actingFor)
    throw coded.permissionDenied(
      "safety_consent_not_in_support_session",
      "Not allowed in a support session: consent is the guardian's own act.",
    );
}

function checkChannel(channel: string): FamilyConsentChannel {
  if (!isFamilyConsentChannel(channel))
    throw coded.invalidArgument(
      "safety_family_consent_unknown_channel",
      "The channel is mobile or console.",
    );
  return channel;
}

// --- the guardian's own -------------------------------------------------------------------------

/**
 * The caller's first-use family consent: whether the app must show the consent step first
 * (`blocking`), the version to show, the documents to link, the processing locations, and per
 * child whether the gated features may run. A caller with no child under 18 here is `not_needed`.
 */
export const familyConsentStatus = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/safety/family-consent" },
  async (): Promise<FamilyConsentStatusWire> =>
    guard(async () => {
      const a = tenantCaller();
      return read(a, (em) => statusOf(em, a));
    }),
);

/**
 * Give the first-use family consent, for every child under 18 the caller is a guardian of in this
 * academy. `version` is the version the app showed: when the consent has moved on, the answer is
 * refused (`safety_family_consent_version_changed`) and nothing is recorded, so the app reloads and
 * shows the new words. The same yes to the same version is not recorded again (a retry, a second
 * device). Refused in a support session (`safety_consent_not_in_support_session`): consent is the
 * guardian's own act. Hotfix #6: never recorded by an athlete's own login for themself (linked as
 * their own guardian). Idempotent per Idempotency-Key.
 */
export const giveFamilyConsent = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/safety/family-consent" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    version: string;
    channel: string;
  }): Promise<FamilyConsentStatusWire> =>
    guard(async () => {
      const a = tenantCaller();
      refuseSupportSession(a);
      const channel = checkChannel(req.channel);
      if (req.version !== FAMILY_CONSENT_VERSION)
        throw coded.failedPrecondition(
          "safety_family_consent_version_changed",
          "The consent changed. Reload and read it again.",
        );
      return write(a, "giveFamilyConsent", req.idempotencyKey, async (em) => {
        const kids = await childrenOf(em, a.userID);
        const entries = await familyConsentEntries(
          em,
          kids.map((x) => x.id as string),
        );
        const at = new Date();
        let remembered = false;
        for (const x of kids) {
          const own = latestFamilyConsentBy(entries, x.id as string, a.userID);
          if (familyConsentGrantCurrent(own)) continue;
          // Hotfix #6 (ACA-2584), as `requireConsentDecider`: the athlete's own login linked as
          // their own guardian gives no family consent for themself (every child here is under
          // 18). Safety's copy of the login, else people; people not answering throws, so nothing
          // is recorded for anyone (fails closed). Their other children, if any, are unaffected.
          if (await isAthleteOwnLogin(a, x)) continue;
          if (!remembered) {
            await rememberCaller(em, a, "guardian");
            remembered = true;
          }
          await decide(em, a, x, true, own, channel, at, req.idempotencyKey);
        }
        return statusOf(em, a);
      });
    }),
);

/**
 * Withdraw the caller's first-use family consent for all their children here. The latest decision
 * stands for a child (as for every consent kind), so the gated features stop for those children,
 * and the caller's own app asks again. Announced as `consent-changed` (kind `data_processing`,
 * granted false), which fires the existing withdrawal purges: Academorix AI forgets its drafts
 * about the child, video analysis unlinks the child's tracks and drops skills attempts. Refused in
 * a support session (`safety_consent_not_in_support_session`), like giving it.
 */
export const withdrawFamilyConsent = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/safety/family-consent/withdraw",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    channel: string;
  }): Promise<FamilyConsentStatusWire> =>
    guard(async () => {
      const a = tenantCaller();
      refuseSupportSession(a);
      const channel = checkChannel(req.channel);
      const { out, withdrawn } = await write(
        a,
        "withdrawFamilyConsent",
        req.idempotencyKey,
        async (em) => {
          const kids = await childrenOf(em, a.userID);
          const entries = await familyConsentEntries(
            em,
            kids.map((x) => x.id as string),
          );
          const at = new Date();
          const done: string[] = [];
          for (const x of kids) {
            const own = latestFamilyConsentBy(entries, x.id as string, a.userID);
            if (!own?.granted) continue;
            await decide(em, a, x, false, own, channel, at, req.idempotencyKey);
            done.push(x.id as string);
          }
          return { out: await statusOf(em, a), withdrawn: { ids: done, at: at.toISOString() } };
        },
      );
      for (const athleteId of withdrawn.ids)
        await announceWithdrawal(a.tenantID, athleteId, withdrawn.at);
      return out;
    }),
);

/** Ids, kind, answer and time only; a failure is logged, never thrown (the decision is saved). */
async function announceWithdrawal(tenantId: string, athleteId: string, at: string): Promise<void> {
  try {
    await consentChanged.publish({
      version: 1,
      dedupeKey: `consent:${athleteId}:${FAMILY_CONSENT_KIND}:${at}`,
      tenantId,
      athleteId,
      kind: FAMILY_CONSENT_KIND,
      granted: false,
      occurredAt: at,
    });
  } catch (e) {
    warn("safety: family consent withdrawal not announced", {
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

// --- console: read-only, per family -------------------------------------------------------------

/**
 * Every family's first-use consent state, read-only, for console staff whose grants cover the
 * child (the Consent Centre report's permission, `console.access`; no new permission). One row per
 * guardian of a child under 18 in reach who is not archived (pending children included, the same
 * children the guardian's own gate counts in `childrenOf`): their state, their latest current yes
 * (time, version, channel) and, per child, whether the gated features may run.
 */
export const familyConsentReport = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/safety/admin/family-consents",
  },
  async (): Promise<FamilyConsentReportWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("consents", a.tenantID);
      requirePermission(a, "console.access", null);
      return read(a, async (em) => {
        const kids = (await em.find(AthleteRow, { status: { $ne: "archived" } })).filter(
          (x) => consoleCovers(a, x.scopePath) && isChild(x),
        );
        const ids = kids.map((x) => x.id as string);
        const byId = new Map(kids.map((x) => [x.id as string, x]));
        const [entries, guardians] = await Promise.all([
          familyConsentEntries(em, ids),
          guardiansOf(em, ids),
        ]);
        const childrenOfGuardian = new Map<string, string[]>();
        for (const [athleteId, users] of guardians)
          for (const u of users)
            childrenOfGuardian.set(u, [...(childrenOfGuardian.get(u) ?? []), athleteId]);
        const names = await userNames(em, [...childrenOfGuardian.keys()]);
        const rows: FamilyConsentReportRowWire[] = [...childrenOfGuardian].map(([userId, own]) => {
          const g = guardianFamilyConsent(entries, userId, own);
          return {
            guardianUserId: userId,
            guardianName: names.get(userId) ?? "Guardian",
            state: g.state === "not_needed" ? "required" : g.state,
            given: g.given,
            children: own
              .map((id) => ({
                athleteId: id,
                athleteName: fullName(byId.get(id)!),
                unlocked: familyConsentUnlocked(entries, id),
              }))
              .sort((p, q) => p.athleteName.localeCompare(q.athleteName)),
          };
        });
        rows.sort((p, q) => p.guardianName.localeCompare(q.guardianName));
        return {
          version: FAMILY_CONSENT_VERSION,
          rows,
          totals: {
            given: rows.filter((r) => r.state === "given").length,
            askAgain: rows.filter((r) => r.state === "ask_again").length,
            required: rows.filter((r) => r.state === "required").length,
            total: rows.length,
          },
        };
      });
    }),
);

// --- the gate other services read ---------------------------------------------------------------

/**
 * Of these athletes in the caller's academy, the ones whose data the gated features (video
 * analysis, Academorix AI, wearables) may process: an adult athlete (18+) always, a child once the
 * standing family consent decision is a current yes. Unknown ids are not allowed. Ids in, ids out.
 */
export async function familyConsentAllowed(em: Em, ids: readonly string[]): Promise<Set<string>> {
  const known = await athletesById(em, ids);
  const entries = await familyConsentEntries(em, [...known.keys()]);
  return new Set(
    ids.filter((id) => {
      const x = known.get(id);
      return !!x && familyConsentUnlocked(entries, id, !isChild(x));
    }),
  );
}

export const familyConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/family-consents" },
  async (req: { athleteIds: string[] }): Promise<{ allowed: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.athleteIds ?? [])].filter((id) => tryFromPublicId("athlete", id));
      if (ids.length > 500)
        throw coded.invalidArgument(
          "safety_500_athletes_per_call_at_most",
          "500 athletes per call at most",
        );
      if (!ids.length) return { allowed: [] };
      const allowed = await read(a, (em) => familyConsentAllowed(em, ids));
      return { allowed: ids.filter((id) => allowed.has(id)) };
    }),
);

// --- the demo world -----------------------------------------------------------------------------

/** The ledger's channel for a consent the demo world records (never sent by an app). */
export const DEMO_FAMILY_CONSENT_CHANNEL = "seed";

/**
 * The demo world's families have given the current consent (round-2 review): without it every
 * demo child's video analysis, AI and wearables would be off in development and staging. For each
 * child under 18 in the caller's academy and each of their guardians whose own latest decision is
 * not a current yes, one ledger row: the guardian, the current version, channel `seed`. Never in
 * production (`assertDemoSeedAllowed` answers not_found); the tenant comes from the caller.
 * Idempotent: a second run finds every yes current and records nothing.
 */
export const seedDemoFamilyConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/demo/family-consents" },
  async (): Promise<{ recorded: number; guardians: number }> =>
    guard(async () => {
      assertDemoSeedAllowed();
      const a = tenantCaller();
      // Committed before the transaction opens (core.ts `rememberTenant`).
      await rememberTenant(a.tenantID);
      return withTenant(await getOrm(), a, async (em) => {
        const kids = (await em.find(AthleteRow, { status: { $ne: "archived" } })).filter(isChild);
        const ids = kids.map((x) => x.id);
        const [entries, guardians] = await Promise.all([
          familyConsentEntries(em, ids),
          guardiansOf(em, ids),
        ]);
        const names = await userNames(em, [...new Set([...guardians.values()].flat())]);
        const at = new Date();
        const seen = new Set<string>();
        let recorded = 0;
        for (const x of kids)
          for (const userId of guardians.get(x.id) ?? []) {
            seen.add(userId);
            if (familyConsentGrantCurrent(latestFamilyConsentBy(entries, x.id, userId))) continue;
            em.create(ConsentRow, {
              id: newPublicId("consentEntry"),
              tenantId: a.tenantID,
              athleteId: x.id,
              kind: FAMILY_CONSENT_KIND,
              granted: true,
              byUser: userId,
              byName: names.get(userId) ?? "Guardian",
              at,
              note: null,
              textVersion: FAMILY_CONSENT_VERSION,
              channel: DEMO_FAMILY_CONSENT_CHANNEL,
            });
            recorded++;
          }
        await em.flush();
        return { recorded, guardians: seen.size };
      });
    }),
);
