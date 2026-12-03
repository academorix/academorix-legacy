import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import {
  MEDIADAY_POSES,
  PHOTO_CONSENT_TEXT_VERSION,
  MEDIADAY_SET_STATUSES,
  MEDIADAY_STUDIO_LOOKS,
  PORTRAIT_METHOD,
  canMoveSet,
  effectivePose,
  isDraftTextVersion,
  isIsoDate,
  isLookMinAge,
  isProcessingTextVersion,
  mediadayLookStatus,
  portraitJobConsentAt,
  sportHoldsBall,
  type MediadayKitCheck,
  type MediadayPose,
  type MediadaySetStatus,
  type MediadayStudioLook,
} from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { UniqueConstraintViolationException } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { notifications } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { requireFresh } from "../../../../../../platform/service-kit/step-up";
import { recordAudit } from "../functions/audit-publish.function";
import {
  assertModuleOn,
  auditScopePath,
  checkId,
  limitOf,
  managerCaller,
  moduleIsOn,
  pageOf,
  readCursor,
} from "../functions/authz.function";
import {
  downloadCaller,
  lookCaller,
  lookReader,
  mayOnTeam,
  overviewCaller,
  runCaller,
} from "../functions/sets-authz.function";
import { checkKitPhoto, kitCheck } from "../functions/sets-files.function";
import { allTeams, careOf, teamFacts } from "../functions/sets-reads.function";
import {
  lookWire,
  type AskFamiliesWire,
  type DownloadWire,
  type LookStateWire,
  type LookWire,
  type OverviewWire,
  type SetPageWire,
  type SetWire,
} from "../functions/sets-wire.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  AiPortraitAskRow,
  LookVersionRow,
  PortraitEventRow,
  PortraitJobRow,
  ProcessingAcceptanceRow,
  ReferencePhotoRow,
  SetMemberRow,
  TeamSetRow,
  type LookVersionEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { checkCredits } from "../services/credits.service";
import {
  leftOutReasonFor,
  lookInUse,
  readinessOf,
  setInReach,
  setRows,
  setView,
} from "../services/sets.service";

/*
 * Media day sets, slice 2 (ACA-867, server shape approved by the CTO on 2 Dec 2026). Behind the
 * `mediaday` module flag (OFF in every environment): every route answers `mediaday_module_off`
 * while it is off, except the overview, which then says `enabled: false` and nothing else.
 * Tenant and caller from AuthData only; order: authorise, `assertModuleOn`, `idempotent()`.
 * Photos are platform/files ids (private bucket); no response carries a child's photo or a URL.
 * Audit: ids, status words and counts only.
 *
 *   GET  /mediaday/overview                      manage / look / run
 *   POST /mediaday/processing-acceptance          manage + "Confirm it's you"
 *   GET  /mediaday/look                           look or run
 *   PUT  /mediaday/look                           look
 *   POST /mediaday/sets                           run on the team
 *   GET  /mediaday/sets                           run (reach-filtered)
 *   GET  /mediaday/sets/:id                       run on the team
 *   PUT  /mediaday/sets/:id/members/:athleteId    run on the team
 *   POST /mediaday/sets/:id/ask-families          run on the team (one ask per athlete, ever)
 *   POST /mediaday/sets/:id/start                 run on the team (consent read at job time)
 *   POST /mediaday/sets/:id/stop                  run on the team
 *   POST /mediaday/sets/:id/send-to-families      run on the team (needs MD-5's review)
 *   POST /mediaday/sets/:id/download              download on the team (the "Use it" portraits)
 */

const op = (a: { tenantID: string }, name: string, key: string, actor: string) => ({
  tenant: a.tenantID,
  actor,
  op: name,
  key,
});

const wrongState = (msg: string) => coded.failedPrecondition("mediaday_set_wrong_state", msg);
const lookIncomplete = () =>
  coded.failedPrecondition(
    "mediaday_look_incomplete",
    "Save the academy look first: a crest and a shirt or tracksuit photo",
  );

// --- the map: overview and processing acceptance ------------------------------------------------

export const mediadayOverview = api(
  { expose: true, auth: true, method: "GET", path: "/mediaday/overview" },
  async (): Promise<OverviewWire> =>
    guard(async () => {
      const { a, rights } = overviewCaller();
      const { canManage, canLook, canRun } = rights;
      const off: OverviewWire = {
        enabled: false,
        processing: { region: "uae", acceptedAt: null, acceptedByName: null, textVersion: null },
        minimumAge: null,
        sets: [],
        credits: null,
        canLook,
        canManage,
        canRun,
      };
      if (!(await moduleIsOn(a))) return off;
      const teams = canRun ? (await allTeams()).filter((t) => mayOnTeam(a, "mediaday.run", t)) : [];
      const byTeam = new Map(teams.map((t) => [t.id, t]));
      const orm = await getOrm();
      const { accepted, look, sets, used } = await withTenant(orm, a, async (em) => ({
        accepted: await em.findOne(
          ProcessingAcceptanceRow,
          {},
          { orderBy: { acceptedAt: "desc", id: "desc" } },
        ),
        look: await em.findOne(LookVersionRow, { status: "in_use" }),
        sets: byTeam.size
          ? await em.find(
              TeamSetRow,
              { teamId: { $in: [...byTeam.keys()] as never[] } },
              { orderBy: { createdAt: "desc", id: "desc" }, limit: 100 },
            )
          : [],
        used: canManage
          ? (
              await em.find(PortraitJobRow, {
                setId: { $ne: null },
                credits: { $ne: null },
              })
            ).reduce((n, j) => n + (j.credits ?? 0), 0)
          : 0,
      }));
      const acceptedBy = (accepted?.acceptedBy as string | null) ?? null;
      const names = acceptedBy
        ? (await careOf({ userIds: [acceptedBy] })).names
        : new Map<string, string>();
      return {
        enabled: true,
        processing: {
          region: "uae",
          acceptedAt: accepted ? accepted.acceptedAt.toISOString() : null,
          acceptedByName: acceptedBy ? (names.get(acceptedBy) ?? null) : null,
          textVersion: accepted?.textVersion ?? null,
        },
        minimumAge: look?.minAge ?? null,
        sets: await setRows(a, sets, byTeam),
        credits: canManage ? { used } : null,
        canLook,
        canManage,
        canRun,
      };
    }),
);

interface ProcessingAcceptanceRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The version of the processing text the owner read (never a `-draft`). */
  textVersion: string;
}

export const acceptProcessing = api(
  { expose: true, auth: true, method: "POST", path: "/mediaday/processing-acceptance" },
  async (req: ProcessingAcceptanceRequest): Promise<{ acceptedAt: string }> =>
    guard(async () => {
      const a = managerCaller();
      await assertModuleOn(a);
      if (typeof req.textVersion !== "string" || !isProcessingTextVersion(req.textVersion))
        throw coded.invalidArgument("mediaday_invalid_argument", "unknown text version");
      if (isDraftTextVersion(req.textVersion))
        throw coded.failedPrecondition(
          "mediaday_processing_text_draft",
          "The processing wording is still a draft",
        );
      // "Confirm it's you": a second factor proved in the last few minutes.
      await requireFresh(a, "standard");
      return idempotent(
        idempotencyStore,
        op(a, "acceptProcessing", req.idempotencyKey, idempotencyActor(a)),
        async () => {
          const now = new Date();
          const id = newPublicId("mediadayProcessingAcceptance");
          await withTenant(await getOrm(), a, async (em) => {
            em.create(ProcessingAcceptanceRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              acceptedBy: a.userID as never,
              acceptedAt: now,
              textVersion: req.textVersion,
              region: "uae",
            });
            await em.flush();
          });
          await recordAudit(a, a.tenantID, {
            action: "media_day_processing.accepted",
            scopePath: auditScopePath(a),
            target: { type: "media_day_processing", id },
            changes: [
              { field: "textVersion", after: req.textVersion, class: "internal" },
              { field: "region", after: "uae", class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { acceptedAt: now.toISOString() };
        },
      );
    }),
);

// --- set-up: the academy look -------------------------------------------------------------------

async function namesOf(userIds: readonly (string | null)[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter((x): x is string => !!x))];
  return ids.length ? (await careOf({ userIds: ids })).names : new Map();
}

const wireOf = (r: LookVersionEntity, names: Map<string, string>): LookWire =>
  lookWire(r, r.createdBy ? (names.get(r.createdBy as string) ?? null) : null);

export const getLook = api(
  { expose: true, auth: true, method: "GET", path: "/mediaday/look" },
  async (): Promise<LookStateWire> =>
    guard(async () => {
      const a = lookReader();
      await assertModuleOn(a);
      const { inUse, latest } = await withTenant(await getOrm(), a, async (em) => ({
        inUse: await em.findOne(LookVersionRow, { status: "in_use" }),
        latest: await em.findOne(LookVersionRow, {}, { orderBy: { version: "desc" } }),
      }));
      const pending =
        latest &&
        (latest.status === "checking" || latest.status === "refused") &&
        latest.version > (inUse?.version ?? 0)
          ? latest
          : null;
      const names = await namesOf([
        (inUse?.createdBy as string | null) ?? null,
        (pending?.createdBy as string | null) ?? null,
      ]);
      return {
        inUse: inUse ? wireOf(inUse, names) : null,
        pending: pending ? wireOf(pending, names) : null,
      };
    }),
);

interface SaveLookRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The version the screen showed (0 before the first look): a newer one is `aborted`. */
  expectedVersion: number;
  studioLook: MediadayStudioLook;
  pose: MediadayPose;
  minimumAge: number;
  shirtFileId: string | null;
  crestFileId: string | null;
  tracksuitFileId: string | null;
}

type Slot = "shirt" | "crest" | "tracksuit";
const SLOTS: readonly Slot[] = ["shirt", "crest", "tracksuit"];

const fileOf = (r: LookVersionEntity | null, s: Slot): string | null =>
  !r
    ? null
    : (((s === "shirt" ? r.shirtFileId : s === "crest" ? r.crestFileId : r.tracksuitFileId) as
        | string
        | null) ?? null);
const checkOf = (r: LookVersionEntity | null, s: Slot): string | null =>
  !r
    ? null
    : ((s === "shirt" ? r.shirtCheck : s === "crest" ? r.crestCheck : r.tracksuitCheck) ?? null);

export const saveLook = api(
  { expose: true, auth: true, method: "PUT", path: "/mediaday/look" },
  async (req: SaveLookRequest): Promise<LookWire> =>
    guard(async () => {
      const a = lookCaller();
      await assertModuleOn(a);
      if (!(MEDIADAY_STUDIO_LOOKS as readonly string[]).includes(req.studioLook))
        throw coded.invalidArgument("mediaday_invalid_argument", "unknown studio look");
      if (!(MEDIADAY_POSES as readonly string[]).includes(req.pose))
        throw coded.invalidArgument("mediaday_invalid_argument", "unknown pose");
      if (!isLookMinAge(req.minimumAge))
        throw coded.invalidArgument(
          "mediaday_min_age_below_floor",
          "The minimum age is a whole number from 6 to 18",
        );
      if (!Number.isInteger(req.expectedVersion) || req.expectedVersion < 0)
        throw coded.invalidArgument("mediaday_invalid_argument", "expectedVersion");
      const wanted: Record<Slot, string | null> = {
        shirt: req.shirtFileId ?? null,
        crest: req.crestFileId ?? null,
        tracksuit: req.tracksuitFileId ?? null,
      };
      for (const s of SLOTS) if (wanted[s]) checkId("file", wanted[s]);
      const ids = SLOTS.map((s) => wanted[s]).filter(Boolean);
      if (new Set(ids).size !== ids.length)
        throw coded.invalidArgument("mediaday_invalid_argument", "Each photo may be named once");
      if (!wanted.crest || (!wanted.shirt && !wanted.tracksuit)) throw lookIncomplete();
      return idempotent(
        idempotencyStore,
        op(a, "saveLook", req.idempotencyKey, idempotencyActor(a)),
        async () => {
          const orm = await getOrm();
          const { inUse, latest } = await withTenant(orm, a, async (em) => ({
            inUse: await em.findOne(LookVersionRow, { status: "in_use" }),
            latest: await em.findOne(LookVersionRow, {}, { orderBy: { version: "desc" } }),
          }));
          const current = latest?.version ?? 0;
          if (req.expectedVersion !== current)
            throw coded.aborted("mediaday_look_changed", "The look changed meanwhile: reload");
          // A photo already sharp in the look in use is not checked again; a new one is checked.
          const checks = {} as Record<Slot, MediadayKitCheck | null>;
          let replaced = 0;
          for (const s of SLOTS) {
            const id = wanted[s];
            if (!id) {
              checks[s] = null;
              if (fileOf(inUse, s)) replaced += 1;
              continue;
            }
            if (fileOf(inUse, s) === id && checkOf(inUse, s) === "sharp") {
              checks[s] = "sharp";
              continue;
            }
            await checkKitPhoto(id, a.userID);
            checks[s] = kitCheck();
            replaced += 1;
          }
          const status = mediadayLookStatus(checks);
          const now = new Date();
          const row = await withTenant(orm, a, async (em) => {
            if (status === "in_use" && inUse) {
              const old = await em.findOne(
                LookVersionRow,
                { id: inUse.id as never },
                { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
              );
              if (!old || old.status !== "in_use")
                throw coded.aborted("mediaday_look_changed", "The look changed meanwhile: reload");
              old.status = "superseded";
              await em.flush();
            }
            const created = em.create(LookVersionRow, {
              id: newPublicId("mediadayLook") as never,
              tenantId: a.tenantID as never,
              version: current + 1,
              studioLook: req.studioLook,
              pose: req.pose,
              minAge: req.minimumAge,
              shirtFileId: wanted.shirt as never,
              crestFileId: wanted.crest as never,
              tracksuitFileId: wanted.tracksuit as never,
              shirtCheck: checks.shirt,
              crestCheck: checks.crest,
              tracksuitCheck: checks.tracksuit,
              status,
              createdBy: a.userID as never,
              createdAt: now,
            });
            await em.flush();
            return created;
          }).catch((e: unknown) => {
            // Two saves racing: the version (or the one-in-use index) lets one win.
            if (e instanceof UniqueConstraintViolationException)
              throw coded.aborted("mediaday_look_changed", "The look changed meanwhile: reload");
            throw e;
          });
          const presetsChanged = inUse
            ? [
                inUse.studioLook !== req.studioLook,
                inUse.pose !== req.pose,
                inUse.minAge !== req.minimumAge,
              ].filter(Boolean).length
            : 3;
          await recordAudit(a, a.tenantID, {
            action: "media_day_look.changed",
            scopePath: auditScopePath(a),
            target: { type: "media_day_look", id: row.id as string },
            changes: [
              { field: "version", before: current, after: row.version, class: "internal" },
              { field: "status", after: status, class: "internal" },
              { field: "presetsChanged", after: presetsChanged, class: "internal" },
              { field: "photosReplaced", after: replaced, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          // A refused version is kept (the screen says which photo and why) and never replaces
          // the look in use ("Your saved crest stays in use").
          return lookWire(row, null);
        },
      );
    }),
);

// --- team sets ----------------------------------------------------------------------------------

const teamNotFound = () => coded.notFound("mediaday_team_not_found", "team not found");

/**
 * A set's planned day, when given: a real `YYYY-MM-DD` that is today or later (UTC). It decides how
 * long the scheduled set holds its members' reference photos (`setHoldsReferencePhotos`).
 */
function checkStartsOn(startsOn: string | undefined, now: Date): string | null {
  if (startsOn === undefined || startsOn === "") return null;
  if (!isIsoDate(startsOn) || startsOn < now.toISOString().slice(0, 10))
    throw coded.invalidArgument(
      "mediaday_set_start_date_invalid",
      "Pick a start date from today on (YYYY-MM-DD)",
    );
  return startsOn;
}

export const createSet = api(
  { expose: true, auth: true, method: "POST", path: "/mediaday/sets" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    teamId: string;
    /**
     * The day the set is planned to run (`YYYY-MM-DD`, today or later). Optional: without one the
     * set holds its members' reference photos for 60 days after it was created; with one, while
     * the day is at most 60 days away (CTO 2 Dec 2026).
     */
    startsOn?: string;
  }): Promise<SetWire> =>
    guard(async () => {
      const a = runCaller();
      await assertModuleOn(a);
      checkId("team", req.teamId);
      const startsOn = checkStartsOn(req.startsOn, new Date());
      return idempotent(
        idempotencyStore,
        op(a, "createSet", req.idempotencyKey, idempotencyActor(a)),
        async () => {
          const team = (await teamFacts([req.teamId])).get(req.teamId);
          if (!team || !mayOnTeam(a, "mediaday.run", team)) throw teamNotFound();
          const look = await lookInUse(a);
          if (!look) throw lookIncomplete();
          const care = await careOf({ teamIds: [team.id] });
          const roster = [...care.athletes.values()].filter(
            (x) => x.status === "active" && x.teams.some((t) => t.teamId === team.id),
          );
          const now = new Date();
          const set = await withTenant(await getOrm(), a, async (em) => {
            const row = em.create(TeamSetRow, {
              id: newPublicId("mediadaySet") as never,
              tenantId: a.tenantID as never,
              teamId: team.id as never,
              lookVersionId: look.id as never,
              pose: effectivePose(look.pose as MediadayPose, sportHoldsBall(team.sportKey)),
              status: "preparing",
              startedBy: null,
              startedAt: null,
              sentAt: null,
              finishedAt: null,
              startsOn,
              createdAt: now,
              updatedAt: now,
              version: 1,
            });
            for (const x of roster)
              em.create(SetMemberRow, {
                id: newPublicId("mediadaySetMember") as never,
                tenantId: a.tenantID as never,
                setId: row.id as never,
                athleteId: x.id as never,
                included: true,
                leftOutReason: null,
                jobId: null,
                tries: 0,
                createdAt: now,
              });
            await em.flush();
            return row;
          }).catch((e: unknown) => {
            if (e instanceof UniqueConstraintViolationException)
              throw coded.failedPrecondition(
                "mediaday_set_already_live",
                "This team already has a set under way",
              );
            throw e;
          });
          await recordAudit(a, a.tenantID, {
            action: "media_day_set.created",
            scopePath: team.scopePath,
            target: { type: "media_day_set", id: set.id as string },
            changes: [
              { field: "status", after: "preparing", class: "internal" },
              { field: "members", after: roster.length, class: "internal" },
              { field: "lookVersion", after: look.version, class: "internal" },
              ...(startsOn
                ? [{ field: "startsOn", after: startsOn, class: "internal" as const }]
                : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return setView(a, set, team);
        },
      );
    }),
);

interface ListSetsRequest {
  teamId?: Query<string>;
  /** preparing | making | in_review | with_families | finished | stopped */
  status?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export const listSets = api(
  { expose: true, auth: true, method: "GET", path: "/mediaday/sets" },
  async (req: ListSetsRequest): Promise<SetPageWire> =>
    guard(async () => {
      const a = runCaller();
      await assertModuleOn(a);
      if (req.teamId) checkId("team", req.teamId);
      if (req.status && !(MEDIADAY_SET_STATUSES as readonly string[]).includes(req.status))
        throw coded.invalidArgument("mediaday_invalid_argument", "unknown status");
      const cursor = readCursor(req.cursor, "mediadaySet");
      const limit = limitOf(req.limit);
      // Reach first: only the teams the caller may run (a coach: their own teams).
      const teams = (await allTeams()).filter((t) => mayOnTeam(a, "mediaday.run", t));
      const byTeam = new Map(teams.map((t) => [t.id, t]));
      const teamIds = req.teamId
        ? [...byTeam.keys()].filter((id) => id === req.teamId)
        : [...byTeam.keys()];
      if (!teamIds.length) return { sets: [], nextCursor: null };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          TeamSetRow,
          {
            teamId: { $in: teamIds as never[] },
            ...(req.status ? { status: req.status as MediadaySetStatus } : {}),
            ...(cursor
              ? {
                  $or: [
                    { createdAt: { $lt: cursor.at } },
                    { createdAt: cursor.at, id: { $lt: cursor.id as never } },
                  ],
                }
              : {}),
          },
          { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: limit + 1 },
        ),
      );
      const page = pageOf(rows, limit, (r) => ({ at: r.createdAt, id: r.id as string }));
      return { sets: await setRows(a, page.rows, byTeam), nextCursor: page.nextCursor };
    }),
);

export const getSet = api(
  { expose: true, auth: true, method: "GET", path: "/mediaday/sets/:id" },
  async ({ id }: { id: string }): Promise<SetWire> =>
    guard(async () => {
      const a = runCaller();
      await assertModuleOn(a);
      checkId("mediadaySet", id);
      const { set, team } = await setInReach(a, id, "mediaday.run");
      return setView(a, set, team);
    }),
);

interface MemberRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  athleteId: string;
  included: boolean;
}

export const setMemberIncluded = api(
  { expose: true, auth: true, method: "PUT", path: "/mediaday/sets/:id/members/:athleteId" },
  async (req: MemberRequest): Promise<SetWire> =>
    guard(async () => {
      const a = runCaller();
      await assertModuleOn(a);
      checkId("mediadaySet", req.id);
      checkId("athlete", req.athleteId);
      if (typeof req.included !== "boolean")
        throw coded.invalidArgument("mediaday_invalid_argument", "included is true or false");
      return idempotent(
        idempotencyStore,
        op(a, "setMemberIncluded", req.idempotencyKey, idempotencyActor(a)),
        async () => {
          const { set, team } = await setInReach(a, req.id, "mediaday.run");
          const out = await withTenant(await getOrm(), a, async (em) => {
            const s = await em.findOne(
              TeamSetRow,
              { id: set.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
            );
            if (!s) throw coded.notFound("mediaday_set_not_found", "set not found");
            if (s.status !== "preparing" && s.status !== "in_review")
              throw wrongState("Members change only while the set is prepared or in review");
            const m = await em.findOne(SetMemberRow, {
              setId: s.id as never,
              athleteId: req.athleteId as never,
            });
            if (!m) throw coded.notFound("mediaday_member_not_found", "member not found");
            const before = m.included;
            m.included = req.included;
            m.leftOutReason = req.included ? null : "coach_left_out";
            s.updatedAt = new Date();
            s.version += 1;
            await em.flush();
            return { s, before };
          });
          await recordAudit(a, a.tenantID, {
            action: "media_day_set.member_changed",
            scopePath: team.scopePath,
            target: { type: "media_day_set", id: req.id, athleteId: req.athleteId },
            changes: [
              { field: "included", before: out.before, after: req.included, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return setView(a, out.s, team);
        },
      );
    }),
);

// --- asking families: one request per family, never a reminder ---------------------------------

export const askFamilies = api(
  { expose: true, auth: true, method: "POST", path: "/mediaday/sets/:id/ask-families" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<AskFamiliesWire> =>
    guard(async () => {
      const a = runCaller();
      await assertModuleOn(a);
      checkId("mediadaySet", req.id);
      return idempotent(
        idempotencyStore,
        op(a, "askFamilies", req.idempotencyKey, idempotencyActor(a)),
        async () => {
          const { set, team } = await setInReach(a, req.id, "mediaday.run");
          if (set.status !== "preparing" && set.status !== "in_review")
            throw wrongState("Families are asked while the set is prepared");
          const orm = await getOrm();
          const { members, asks, refs } = await withTenant(orm, a, async (em) => {
            const rows = await em.find(SetMemberRow, { setId: set.id as never, included: true });
            const ids = rows.map((m) => m.athleteId as string);
            return {
              members: rows,
              asks: ids.length
                ? await em.find(AiPortraitAskRow, { athleteId: { $in: ids as never[] } })
                : [],
              refs: ids.length
                ? await em.find(ReferencePhotoRow, {
                    athleteId: { $in: ids as never[] },
                    removedAt: null,
                  })
                : [],
            };
          });
          const asked = new Set(asks.map((x) => x.athleteId as string));
          const care = await careOf({ athleteIds: members.map((m) => m.athleteId as string) });
          const rows = await readinessOf(
            members,
            18,
            asked,
            new Set(refs.map((r) => r.athleteId as string)),
            care.athletes,
          );
          // Asked: the photo answer is yes and the AI portrait answer was never asked.
          const toAsk = rows.filter((r) => r.photos === "yes" && r.aiPortrait === "not_asked");
          const alreadyAsked = rows.filter((r) => r.aiPortrait !== "not_asked").length;
          const intents = toAsk.flatMap((r) => {
            const x = r.athlete;
            if (!x || x.status !== "active") return [];
            const adult = x.age !== null && x.age >= 18 && !!x.athleteUserId;
            const to = adult ? [x.athleteUserId as string] : x.guardianUserIds;
            // No child's name and no photo in a notification: the Consent Centre names the child.
            return to.map((userId) => ({
              category: "documents",
              kind: "mediaday_ai_portrait_ask",
              dedupeKey: `mediaday-ask:${x.id}:${userId}`,
              recipientUserId: userId,
              athleteId: x.id,
              title: "A question about Media day",
              body: "Your academy asks whether it may make an AI studio portrait. Answer in the Consent Centre.",
              data: { route: "consents", kind: "ai_portrait" },
            }));
          });
          // Notify first (keyed, so a retry never sends twice), then record the asks: a recorded ask is never repeated.
          if (intents.length) await notifications.emitIntents({ intents });
          const now = new Date();
          const tenant = fromPublicId("tenant", a.tenantID);
          let inserted = 0;
          await withTenant(orm, a, async (em) => {
            for (const r of toAsk) {
              if (!r.athlete || r.athlete.status !== "active") continue;
              const res = await em.execute(
                `INSERT INTO ai_portrait_asks (id, tenant_id, athlete_id, set_id, asked_by, asked_at)
                 VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, ?)
                 ON CONFLICT DO NOTHING`,
                [
                  fromPublicId("mediadayAsk", newPublicId("mediadayAsk")),
                  tenant,
                  fromPublicId("athlete", r.athlete.id),
                  fromPublicId("mediadaySet", set.id as string),
                  fromPublicId("user", a.userID),
                  now,
                ],
                "run",
              );
              inserted += Number((res as { affectedRows?: number }).affectedRows ?? 0);
            }
          });
          await recordAudit(a, a.tenantID, {
            action: "media_day_set.families_asked",
            scopePath: team.scopePath,
            target: { type: "media_day_set", id: req.id },
            changes: [
              { field: "asked", after: inserted, class: "internal" },
              { field: "alreadyAsked", after: alreadyAsked, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { asked: inserted, alreadyAsked };
        },
      );
    }),
);

// --- start, stop, send --------------------------------------------------------------------------

const alreadyLive = () =>
  coded.failedPrecondition(
    "mediaday_job_already_live",
    "An athlete in this set already has a portrait waiting or being made",
  );

export const startSet = api(
  { expose: true, auth: true, method: "POST", path: "/mediaday/sets/:id/start" },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<SetWire> =>
    guard(async () => {
      const a = runCaller();
      await assertModuleOn(a);
      checkId("mediadaySet", req.id);
      return idempotent(
        idempotencyStore,
        op(a, "startSet", req.idempotencyKey, idempotencyActor(a)),
        async () => {
          const { set, team } = await setInReach(a, req.id, "mediaday.run");
          if (set.status !== "preparing") throw wrongState("Only a prepared set starts");
          // The set pins the look in use NOW: a later change applies to later sets only.
          const look = await lookInUse(a);
          if (!look) throw lookIncomplete();
          const orm = await getOrm();
          const { members, asks, refs } = await withTenant(orm, a, async (em) => {
            const rows = await em.find(SetMemberRow, { setId: set.id as never });
            const ids = rows.map((m) => m.athleteId as string);
            return {
              members: rows,
              asks: ids.length
                ? await em.find(AiPortraitAskRow, { athleteId: { $in: ids as never[] } })
                : [],
              refs: ids.length
                ? await em.find(ReferencePhotoRow, {
                    athleteId: { $in: ids as never[] },
                    removedAt: null,
                  })
                : [],
            };
          });
          const care = await careOf({ athleteIds: members.map((m) => m.athleteId as string) });
          // Readiness and both consents are read NOW, at job time, for each athlete.
          const rows = await readinessOf(
            members,
            look.minAge,
            new Set(asks.map((x) => x.athleteId as string)),
            new Set(refs.map((r) => r.athleteId as string)),
            care.athletes,
          );
          const at = new Date();
          const ready = rows.filter(
            (r) =>
              r.readiness === "ready" &&
              portraitJobConsentAt(
                {
                  athleteId: r.member.athleteId as string,
                  // Safety's answer is the consent in force now; restated in the domain's shape.
                  photo: {
                    athleteId: r.member.athleteId as string,
                    state: {
                      granted: r.photos === "yes",
                      textVersion: PHOTO_CONSENT_TEXT_VERSION,
                      askAgain: false,
                    },
                  },
                  aiPortrait: r.aiPortrait,
                },
                at,
              ).ok,
          );
          if (!ready.length)
            throw coded.failedPrecondition(
              "mediaday_set_nobody_ready",
              "Nobody in this set is ready for a portrait yet",
            );
          const refByAthlete = new Map(
            refs.map((r) => [r.athleteId as string, r.fileId as string]),
          );
          const kit = [look.shirtFileId, look.crestFileId, look.tracksuitFileId]
            .map((x) => (x as string | null) ?? null)
            .filter((x): x is string => x !== null);
          // MD-8: the shared AI ledger must not already be stopped for the person starting it.
          await checkCredits(newPublicId("mediadayPortrait"), a);
          const readyIds = new Set(ready.map((r) => r.member.id as string));
          const out = await withTenant(orm, a, async (em) => {
            const s = await em.findOne(
              TeamSetRow,
              { id: set.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
            );
            if (!s || s.status !== "preparing") throw wrongState("Only a prepared set starts");
            const live = await em.count(PortraitJobRow, {
              athleteId: { $in: ready.map((r) => r.member.athleteId) as never[] },
              status: { $in: ["queued", "running"] },
            });
            if (live > 0) throw alreadyLive();
            let jobs = 0;
            let leftOut = 0;
            for (const r of rows) {
              const m = await em.findOne(SetMemberRow, { id: r.member.id as never });
              if (!m) continue;
              if (!readyIds.has(m.id as string)) {
                if (m.included) leftOut += 1;
                m.leftOutReason = leftOutReasonFor(r.readiness) ?? "consent_missing";
                continue;
              }
              const reference = refByAthlete.get(m.athleteId as string);
              if (!reference) continue;
              const job = em.create(PortraitJobRow, {
                id: newPublicId("mediadayPortrait") as never,
                tenantId: a.tenantID as never,
                athleteId: m.athleteId as never,
                requestedBy: a.userID as never,
                status: "queued",
                provider: "fake",
                method: PORTRAIT_METHOD,
                referenceFileId: reference as never,
                kitFileIds: [...kit],
                resultFileId: null,
                providerRef: null,
                failureCode: null,
                attempts: 0,
                credits: null,
                costMicros: null,
                retryAfter: null,
                setId: s.id as never,
                createdAt: at,
                startedAt: null,
                finishedAt: null,
                updatedAt: at,
                version: 1,
              });
              em.create(PortraitEventRow, {
                id: newPublicId("mediadayPortraitEvent") as never,
                tenantId: a.tenantID as never,
                jobId: job.id as never,
                fromStatus: null,
                toStatus: "queued",
                at,
                actorId: a.userID as never,
              });
              m.jobId = job.id as never;
              m.leftOutReason = null;
              jobs += 1;
            }
            s.status = "making";
            s.lookVersionId = look.id as never;
            s.pose = effectivePose(look.pose as MediadayPose, sportHoldsBall(team.sportKey));
            s.startedBy = a.userID as never;
            s.startedAt = at;
            s.updatedAt = at;
            s.version += 1;
            await em.flush();
            return { s, jobs, leftOut };
          }).catch((e: unknown) => {
            // The one-live-job-per-athlete index: a single request raced this start.
            if (e instanceof UniqueConstraintViolationException) throw alreadyLive();
            throw e;
          });
          await recordAudit(a, a.tenantID, {
            action: "media_day_set.started",
            scopePath: team.scopePath,
            target: { type: "media_day_set", id: req.id },
            changes: [
              { field: "status", before: "preparing", after: "making", class: "internal" },
              { field: "jobs", after: out.jobs, class: "internal" },
              { field: "leftOut", after: out.leftOut, class: "internal" },
              { field: "lookVersion", after: look.version, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return setView(a, out.s, team);
        },
      );
    }),
);

export const stopSet = api(
  { expose: true, auth: true, method: "POST", path: "/mediaday/sets/:id/stop" },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<SetWire> =>
    guard(async () => {
      const a = runCaller();
      await assertModuleOn(a);
      checkId("mediadaySet", req.id);
      return idempotent(
        idempotencyStore,
        op(a, "stopSet", req.idempotencyKey, idempotencyActor(a)),
        async () => {
          const { set, team } = await setInReach(a, req.id, "mediaday.run");
          const out = await withTenant(await getOrm(), a, async (em) => {
            const s = await em.findOne(
              TeamSetRow,
              { id: set.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
            );
            if (!s) throw coded.notFound("mediaday_set_not_found", "set not found");
            const from = s.status as MediadaySetStatus;
            if (!canMoveSet(from, "stopped"))
              throw wrongState("This set can't be stopped any more");
            const jobs = await em.find(
              PortraitJobRow,
              { setId: s.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
            );
            // Queued portraits are cancelled; one being made finishes (the domain rule).
            const now = new Date();
            let cancelled = 0;
            for (const j of jobs) {
              if (j.status !== "queued") continue;
              em.create(PortraitEventRow, {
                id: newPublicId("mediadayPortraitEvent") as never,
                tenantId: a.tenantID as never,
                jobId: j.id as never,
                fromStatus: "queued",
                toStatus: "cancelled",
                at: now,
                actorId: a.userID as never,
              });
              j.status = "cancelled";
              j.finishedAt = now;
              j.updatedAt = now;
              j.version += 1;
              cancelled += 1;
            }
            const anyMade = jobs.some((j) => j.status === "succeeded" || j.status === "running");
            const to: MediadaySetStatus = from === "making" && anyMade ? "in_review" : "stopped";
            s.status = to;
            if (to === "stopped") s.finishedAt = now;
            s.updatedAt = now;
            s.version += 1;
            await em.flush();
            return { s, from, to, cancelled };
          });
          await recordAudit(a, a.tenantID, {
            action: "media_day_set.stopped",
            scopePath: team.scopePath,
            target: { type: "media_day_set", id: req.id },
            changes: [
              { field: "status", before: out.from, after: out.to, class: "internal" },
              { field: "jobsCancelled", after: out.cancelled, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return setView(a, out.s, team);
        },
      );
    }),
);

/**
 * The portraits a coach approved (MD-5). The review routes (ACA-1101) are not built, so no
 * portrait is approved yet and nothing can be sent: this answers an empty set until they land.
 */
async function coachApprovedJobIds(_jobIds: readonly string[]): Promise<Set<string>> {
  return new Set();
}

export const sendSetToFamilies = api(
  { expose: true, auth: true, method: "POST", path: "/mediaday/sets/:id/send-to-families" },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<SetWire> =>
    guard(async () => {
      const a = runCaller();
      await assertModuleOn(a);
      checkId("mediadaySet", req.id);
      return idempotent(
        idempotencyStore,
        op(a, "sendSetToFamilies", req.idempotencyKey, idempotencyActor(a)),
        async () => {
          const { set, team } = await setInReach(a, req.id, "mediaday.run");
          if (!canMoveSet(set.status as MediadaySetStatus, "with_families"))
            throw wrongState("Only a set in review is sent to families");
          const orm = await getOrm();
          const { members, jobs } = await withTenant(orm, a, async (em) => ({
            members: await em.find(SetMemberRow, { setId: set.id as never, included: true }),
            jobs: await em.find(PortraitJobRow, { setId: set.id as never, status: "succeeded" }),
          }));
          const made = new Set(jobs.map((j) => j.id as string));
          const portraits = members
            .map((m) => m.jobId as string | null)
            .filter((id): id is string => !!id && made.has(id));
          const approved = await coachApprovedJobIds(portraits);
          // Every included member's portrait must be coach-approved (or the member left out).
          if (!portraits.length || portraits.some((id) => !approved.has(id)))
            throw coded.failedPrecondition(
              "mediaday_set_not_reviewed",
              "Every portrait needs the coach's review before it goes to families",
            );
          const out = await withTenant(orm, a, async (em) => {
            const s = await em.findOne(
              TeamSetRow,
              { id: set.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
            );
            if (!s || !canMoveSet(s.status as MediadaySetStatus, "with_families"))
              throw wrongState("Only a set in review is sent to families");
            const now = new Date();
            s.status = "with_families";
            s.sentAt = now;
            s.updatedAt = now;
            s.version += 1;
            await em.flush();
            return s;
          });
          await recordAudit(a, a.tenantID, {
            action: "media_day_set.sent",
            scopePath: team.scopePath,
            target: { type: "media_day_set", id: req.id },
            changes: [
              { field: "status", before: "in_review", after: "with_families", class: "internal" },
              { field: "portraits", after: portraits.length, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return setView(a, out, team);
        },
      );
    }),
);

/**
 * The portraits a family chose "Use it" for (MD-5), as 10-minute signed links to a derived,
 * EXIF-free variant. The family routes (ACA-1101) are not built, so no portrait is chosen yet:
 * this answers no link until they land.
 */
async function familyChosenLinks(_setId: string): Promise<DownloadWire["links"]> {
  return [];
}

export const downloadSet = api(
  { expose: true, auth: true, method: "POST", path: "/mediaday/sets/:id/download" },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<DownloadWire> =>
    guard(async () => {
      const a = downloadCaller();
      await assertModuleOn(a);
      checkId("mediadaySet", req.id);
      return idempotent(
        idempotencyStore,
        op(a, "downloadSet", req.idempotencyKey, idempotencyActor(a)),
        async () => {
          const { set, team } = await setInReach(a, req.id, "mediaday.download");
          if (set.status !== "with_families" && set.status !== "finished")
            throw wrongState("Portraits are downloaded once the set went to families");
          const links = await familyChosenLinks(set.id as string);
          // Every download is audited: who, the set and a count; never a link or a file id.
          await recordAudit(a, a.tenantID, {
            action: "media_day_set.downloaded",
            scopePath: team.scopePath,
            target: { type: "media_day_set", id: req.id },
            changes: [{ field: "portraits", after: links.length, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { links };
        },
      );
    }),
);
