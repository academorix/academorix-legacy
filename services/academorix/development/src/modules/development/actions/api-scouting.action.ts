import {
  canReadScoutingNote,
  canReadWatchList,
  checkTrialInvite,
  sport,
  validateScoutingNote,
  type ScoutingViewer,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { people } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { rootOf } from "./api-pathways.action";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  DevAthleteRow,
  ProspectRow,
  ScoutingNoteRow,
  WatchListRow,
  type ProspectRec,
  type ScoutingNoteRec,
  type WatchListRec,
} from "../../../database/entities/entities";
import {
  activeEnrollments,
  mayHave,
  nameOf,
  teamsById,
  today,
  type Caller,
  type Em,
} from "../functions/model.function";
import { getOrm } from "../../../database/orm";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import type {
  ProspectViewWire,
  ScoutingNoteViewWire,
  ScoutingOverviewWire,
  ScoutingSubjectViewWire,
  ScoutingSubjectWire,
  WatchListViewWire,
} from "../functions/wire.function";
import type { ActionContext } from "#lib/kit/action";
import { gate } from "../functions/gate.function";
import { callerName } from "./caller-name";

/*
 * Scouting — restricted. Every endpoint needs scouting access (`scouting.read`, or the panel);
 * athletes and guardians never qualify. Note visibility is the domain's `canReadScoutingNote`,
 * applied on every read. The audit log records that a note was written, never what it says.
 */

function viewerOf(a: Caller): ScoutingViewer {
  const canReadShared = mayHave(a, "scouting.read");
  const isPanel = mayHave(a, "scouting.panel");
  if (!canReadShared && !isPanel)
    throw coded.permissionDenied(
      "development_scouting_is_restricted_to_coaching_staff",
      "Scouting is restricted to coaching staff with scouting access",
    );
  return { userId: a.userID, canReadShared, isPanel };
}

const canWrite = (a: Caller) => mayHave(a, "scouting.write");

const subjectKey = (s: ScoutingSubjectWire) =>
  s.kind === "athlete" ? `athlete:${s.athleteId}` : `prospect:${s.prospectId}`;
const subjectOf = (kind: string, id: string): ScoutingSubjectWire =>
  kind === "athlete" ? { kind, athleteId: id } : { kind, prospectId: id };
const subjectId = (s: ScoutingSubjectWire) =>
  (s.kind === "athlete" ? s.athleteId : s.prospectId) ?? "";

function parseSubject(s: ScoutingSubjectWire): ScoutingSubjectWire {
  if (s.kind === "athlete" && s.athleteId) return { kind: "athlete", athleteId: s.athleteId };
  if (s.kind === "prospect" && s.prospectId) return { kind: "prospect", prospectId: s.prospectId };
  throw coded.invalidArgument(
    "development_subject_is_kind_athlete_athleteid_or_kind",
    "subject is { kind: athlete, athleteId } or { kind: prospect, prospectId }",
  );
}

interface Ctx {
  em: Em;
  a: Caller;
  viewer: ScoutingViewer;
  notes: ScoutingNoteRec[];
  subjects: Map<string, ScoutingSubjectViewWire>;
}

async function context(em: Em, a: Caller): Promise<Ctx> {
  const viewer = viewerOf(a);
  const all = await em.find(ScoutingNoteRow, {}, { orderBy: { createdAt: "desc" } });
  const notes = all.filter((n) =>
    canReadScoutingNote(
      { authorUserId: n.authorUserId as never, visibility: n.visibility as never },
      viewer,
    ),
  );
  return { em, a, viewer, notes, subjects: new Map() };
}

async function subjectViews(ctx: Ctx, subjects: ScoutingSubjectWire[]): Promise<void> {
  const need = subjects.filter((s) => !ctx.subjects.has(subjectKey(s)));
  const athleteIds = need.filter((s) => s.kind === "athlete").map((s) => s.athleteId!);
  const prospectIds = need.filter((s) => s.kind === "prospect").map((s) => s.prospectId!);
  const athletes = athleteIds.length
    ? await ctx.em.find(DevAthleteRow, { id: { $in: athleteIds as never[] } })
    : [];
  const ens = await activeEnrollments(ctx.em, athleteIds);
  const teams = await teamsById(
    ctx.em,
    ens.map((e) => e.teamId),
  );
  for (const x of athletes) {
    const e = ens.find((y) => y.athleteId === x.id);
    const t = e ? teams.get(e.teamId) : undefined;
    ctx.subjects.set(`athlete:${x.id}`, {
      subject: { kind: "athlete", athleteId: x.id },
      name: nameOf(x),
      detail: t ? `${t.name} · ${sport(t.sportKey).name}` : "Academy athlete",
    });
  }
  const prospects = prospectIds.length
    ? await ctx.em.find(ProspectRow, { id: { $in: prospectIds as never[] } })
    : [];
  for (const p of prospects)
    ctx.subjects.set(`prospect:${p.id}`, {
      subject: { kind: "prospect", prospectId: p.id },
      name: `${p.firstName} ${p.lastName}`,
      detail: [
        p.currentClub ?? "No club",
        p.birthYear ? `b. ${p.birthYear}` : null,
        sport(p.sportKey).name,
      ]
        .filter(Boolean)
        .join(" · "),
    });
}

async function checkSubject(ctx: Ctx, s: ScoutingSubjectWire) {
  await subjectViews(ctx, [s]);
  if (!ctx.subjects.has(subjectKey(s)))
    throw coded.notFound("development_api_scouting_not_found", `${s.kind} not found`);
}

const noteView = (ctx: Ctx, n: ScoutingNoteRec): ScoutingNoteViewWire => {
  const s = subjectOf(n.subjectKind, n.subjectId);
  return {
    id: n.id,
    subject: ctx.subjects.get(subjectKey(s)) ?? { subject: s, name: "Unknown", detail: "" },
    authorName: n.authorName,
    isMine: n.authorUserId === ctx.a.userID,
    visibility: n.visibility,
    rating: n.rating,
    tags: [...n.tags],
    body: n.body,
    context: n.context ?? null,
    createdAt: n.createdAt.toISOString(),
  };
};

function avgRating(ctx: Ctx, s: ScoutingSubjectWire): number | null {
  const ns = ctx.notes.filter((n) => n.subjectKind === s.kind && n.subjectId === subjectId(s));
  return ns.length
    ? Math.round((ns.reduce((t, n) => t + n.rating, 0) / ns.length) * 10) / 10
    : null;
}

const leadHref = (leadId: string | null) => (leadId ? `/enrollment/leads/${leadId}` : null);

function readableLists(ctx: Ctx, lists: WatchListRec[]) {
  return lists.filter((w) =>
    canReadWatchList(
      { ownerUserId: w.ownerUserId as never, visibility: w.visibility as never },
      ctx.viewer,
    ),
  );
}

function prospectView(ctx: Ctx, p: ProspectRec, lists: WatchListRec[]): ProspectViewWire {
  const s: ScoutingSubjectWire = { kind: "prospect", prospectId: p.id };
  return {
    id: p.id,
    firstName: p.firstName,
    lastName: p.lastName,
    birthYear: p.birthYear ?? null,
    sportKey: p.sportKey,
    currentClub: p.currentClub ?? null,
    position: p.position ?? null,
    contactName: p.contactName ?? null,
    contactEmail: p.contactEmail ?? null,
    createdAt: p.createdAt.toISOString(),
    createdBy: p.createdBy,
    age: p.birthYear ? new Date().getUTCFullYear() - p.birthYear : null,
    notes: ctx.notes.filter((n) => n.subjectKind === "prospect" && n.subjectId === p.id).length,
    avgRating: avgRating(ctx, s),
    watchLists: readableLists(ctx, lists)
      .filter((w) =>
        w.entries.some((e) => subjectKey(e.subject as ScoutingSubjectWire) === subjectKey(s)),
      )
      .map((w) => w.name),
    invite: p.invitedAt
      ? {
          invitedAt: p.invitedAt.toISOString(),
          trialOn: p.trialOn ?? null,
          leadId: p.leadId ?? null,
          leadHref: leadHref(p.leadId ?? null),
        }
      : null,
  };
}

async function watchListView(ctx: Ctx, w: WatchListRec): Promise<WatchListViewWire> {
  const subjects = w.entries.map((e) => e.subject as ScoutingSubjectWire);
  await subjectViews(ctx, subjects);
  return {
    id: w.id,
    name: w.name,
    sportKey: w.sportKey ?? null,
    visibility: w.visibility,
    ownerName: w.ownerName,
    isMine: w.ownerUserId === ctx.a.userID,
    entries: w.entries.flatMap((e) => {
      const s = e.subject as ScoutingSubjectWire;
      const view = ctx.subjects.get(subjectKey(s));
      return view
        ? [
            {
              subject: view,
              addedAt: e.addedAt,
              addedByName: e.addedByName,
              note: e.note,
              avgRating: avgRating(ctx, s),
            },
          ]
        : [];
    }),
  };
}

// --- endpoints ----------------------------------------------------------------------------------

/** The body of `scoutingOverview`: the generated wrapper does the session, the permission, the transaction. */
export async function scoutingOverviewHandler({
  a,
  em,
}: ActionContext): Promise<ScoutingOverviewWire> {
  const ctx = await context(em, a);
  const prospects = await em.find(ProspectRow, {}, { orderBy: { lastName: "asc" } });
  const lists = await em.find(WatchListRow, {}, { orderBy: { updatedAt: "desc" } });
  const recent = ctx.notes.slice(0, 20);
  await subjectViews(
    ctx,
    recent.map((n) => subjectOf(n.subjectKind, n.subjectId)),
  );
  const watchLists: WatchListViewWire[] = [];
  for (const w of readableLists(ctx, lists)) watchLists.push(await watchListView(ctx, w));
  return {
    prospects: prospects.map((p) => prospectView(ctx, p, lists)),
    watchLists,
    recentNotes: recent.map((n) => noteView(ctx, n)),
    can: { write: canWrite(a), panel: ctx.viewer.isPanel, invite: canWrite(a) },
    crm: true,
  };
}

/** The body of `scoutingNotes`: the generated wrapper does the session, the permission, the transaction. */
export async function scoutingNotesHandler(
  { a, em }: ActionContext,
  req: {
    kind: Query<"kind">;
    id: Query<"id">;
  },
): Promise<{ notes: ScoutingNoteViewWire[] }> {
  const ctx = await context(em, a);
  const s = parseSubject(subjectOf(req.kind, req.id));
  await checkSubject(ctx, s);
  return {
    notes: ctx.notes
      .filter((n) => n.subjectKind === s.kind && n.subjectId === subjectId(s))
      .map((n) => noteView(ctx, n)),
  };
}

interface AddNoteRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  subject: ScoutingSubjectWire;
  visibility: string;
  rating: number;
  tags: string[];
  body: string;
  context?: string | null;
}

export const addScoutingNote = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/development/scouting/notes",
  },
  async (req: AddNoteRequest): Promise<ScoutingNoteViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pathways", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addScoutingNote",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await context(em, a);
            if (!canWrite(a))
              throw coded.permissionDenied(
                "development_you_can_read_scouting_notes_but_not",
                "You can read scouting notes but not add them",
              );
            const s = parseSubject(req.subject);
            await checkSubject(ctx, s);
            const errors = validateScoutingNote(req);
            if (req.visibility === "panel" && !ctx.viewer.isPanel)
              errors.visibility = "Only panel members can write panel-only notes";
            const first = Object.values(errors)[0];
            if (first) throw coded.invalidArgument("development_api_scouting_invalid_input", first);
            const n = em.create(ScoutingNoteRow, {
              id: newPublicId("scoutingNote"),
              tenantId: a.tenantID as never,
              subjectKind: s.kind,
              subjectId: subjectId(s),
              authorUserId: a.userID as never,
              authorName: await callerName(a),
              visibility: req.visibility,
              rating: req.rating,
              tags: req.tags
                .map((t) => t.trim())
                .filter(Boolean)
                .slice(0, 8),
              body: req.body.trim(),
              context: req.context?.trim() || null,
              createdAt: new Date(),
            });
            await em.flush();
            return noteView(ctx, n);
          });
          // The body is restricted: the audit log records the note, not what it says.
          await recordAudit(a, a.tenantID, {
            action: "scouting_note.added",
            scopePath: rootOf(a),
            target: { type: "scouting_note", id: out.id, label: out.subject.name },
            changes: [
              { field: "visibility", after: out.visibility, class: "internal" },
              { field: "rating", after: out.rating, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, rootOf(a), "scouting_note", out.id, "create"),
            ),
          );
          return out;
        },
      );
    }),
);

interface SaveProspectRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  firstName: string;
  lastName: string;
  birthYear: number | null;
  sportKey: string;
  currentClub: string | null;
  position: string | null;
  contactName: string | null;
  contactEmail: string | null;
}

export const saveProspect = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/development/scouting/prospects",
  },
  async (req: SaveProspectRequest): Promise<ProspectViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pathways", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveProspect",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await context(em, a);
            if (!canWrite(a))
              throw coded.permissionDenied(
                "development_you_cannot_add_prospects",
                "You can't add prospects",
              );
            const year = new Date().getUTCFullYear();
            if (!req.firstName.trim())
              throw coded.invalidArgument(
                "development_first_name_is_required",
                "First name is required",
              );
            if (!req.lastName.trim())
              throw coded.invalidArgument(
                "development_last_name_is_required",
                "Last name is required",
              );
            if (req.birthYear !== null && (req.birthYear < year - 30 || req.birthYear > year - 3))
              throw coded.invalidArgument(
                "development_check_year_of_birth",
                "Check the year of birth",
              );
            if (req.contactEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(req.contactEmail))
              throw coded.invalidArgument("development_enter_valid_email", "Enter a valid email");
            const fields = {
              firstName: req.firstName.trim(),
              lastName: req.lastName.trim(),
              birthYear: req.birthYear,
              sportKey: req.sportKey,
              currentClub: req.currentClub?.trim() || null,
              position: req.position?.trim() || null,
              contactName: req.contactName?.trim() || null,
              contactEmail: req.contactEmail?.trim() || null,
            };
            let p = req.id ? await em.findOne(ProspectRow, { id: req.id as never }) : null;
            if (req.id && !p)
              throw coded.notFound("development_prospect_not_found", "prospect not found");
            if (p) Object.assign(p, fields);
            else
              p = em.create(ProspectRow, {
                id: newPublicId("prospect"),
                tenantId: a.tenantID as never,
                ...fields,
                createdAt: new Date(),
                createdBy: a.userID as never,
                invitedAt: null,
                trialOn: null,
                leadId: null,
              });
            await em.flush();
            return prospectView(ctx, p, await em.find(WatchListRow, {}));
          });
          await recordAudit(a, a.tenantID, {
            action: "prospect.saved",
            scopePath: rootOf(a),
            target: { type: "prospect", id: out.id, label: `${out.firstName} ${out.lastName}` },
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

interface SaveWatchListRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  name: string;
  sportKey: string | null;
  visibility: string;
}

export const saveWatchList = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/development/scouting/watch-lists",
  },
  async (req: SaveWatchListRequest): Promise<WatchListViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pathways", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveWatchList",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await context(em, a);
            if (!canWrite(a))
              throw coded.permissionDenied(
                "development_you_cannot_manage_watch_lists",
                "You can't manage watch lists",
              );
            if (!req.name.trim())
              throw coded.invalidArgument("development_name_watch_list", "Name the watch list");
            if (req.visibility !== "private" && req.visibility !== "coaches")
              throw coded.invalidArgument(
                "development_visibility_is_private_coaches",
                "visibility is private | coaches",
              );
            let w = req.id ? await em.findOne(WatchListRow, { id: req.id as never }) : null;
            if (req.id && (!w || !readableLists(ctx, [w]).length))
              throw coded.notFound("development_watch_list_not_found", "watch list not found");
            if (w && w.ownerUserId !== a.userID)
              throw coded.permissionDenied(
                "development_only_owner_can_rename_or_share",
                "Only the owner can rename or share this list",
              );
            if (w) {
              w.name = req.name.trim();
              w.sportKey = req.sportKey;
              w.visibility = req.visibility;
              w.updatedAt = new Date();
            } else
              w = em.create(WatchListRow, {
                id: newPublicId("watchList"),
                tenantId: a.tenantID as never,
                name: req.name.trim(),
                sportKey: req.sportKey,
                ownerUserId: a.userID as never,
                ownerName: await callerName(a),
                visibility: req.visibility,
                entries: [],
                updatedAt: new Date(),
              });
            await em.flush();
            return watchListView(ctx, w);
          });
          await recordAudit(a, a.tenantID, {
            action: "watch_list.saved",
            scopePath: rootOf(a),
            target: { type: "watch_list", id: out.id, label: out.name },
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

interface WatchEntryRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  watchListId: string;
  subject: ScoutingSubjectWire;
  on: boolean;
  note?: string | null;
}

export const setWatchListEntry = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/development/scouting/watch-lists/:watchListId/entries",
  },
  async (req: WatchEntryRequest): Promise<WatchListViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pathways", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setWatchListEntry",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await context(em, a);
            const w = await em.findOne(WatchListRow, { id: req.watchListId as never });
            if (!w || !readableLists(ctx, [w]).length)
              throw coded.notFound("development_watch_list_not_found", "watch list not found");
            if (!canWrite(a))
              throw coded.permissionDenied(
                "development_you_cannot_change_watch_lists",
                "You can't change watch lists",
              );
            const s = parseSubject(req.subject);
            await checkSubject(ctx, s);
            const rest = w.entries.filter(
              (e) => subjectKey(e.subject as ScoutingSubjectWire) !== subjectKey(s),
            );
            w.entries = req.on
              ? [
                  ...rest,
                  {
                    subject: s as never,
                    addedBy: a.userID as never,
                    addedByName: await callerName(a),
                    addedAt: new Date().toISOString(),
                    note: req.note?.trim() || null,
                  },
                ]
              : rest;
            w.updatedAt = new Date();
            await em.flush();
            return watchListView(ctx, w);
          });
          await recordAudit(a, a.tenantID, {
            action: "watch_list.saved",
            scopePath: rootOf(a),
            target: { type: "watch_list", id: out.id, label: out.name },
            changes: [{ field: "entries", after: out.entries.length, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

interface InviteRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  prospectId: string;
  trialOn: string | null;
}

/**
 * Records the trial invite and, when the caller may use the CRM, creates a lead through
 * people's API (coaches without `leads.*` still invite; the front desk picks it up).
 */
export const inviteProspectToTrial = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/development/scouting/prospects/:prospectId/invite",
  },
  async (req: InviteRequest): Promise<ProspectViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pathways", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "inviteProspectToTrial",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const prospect = await withTenant(orm, a, async (em) => {
            await context(em, a);
            if (!canWrite(a))
              throw coded.permissionDenied(
                "development_you_cannot_invite_prospects",
                "You can't invite prospects",
              );
            const p = await em.findOne(ProspectRow, { id: req.prospectId as never });
            if (!p) throw coded.notFound("development_prospect_not_found", "prospect not found");
            const why = checkTrialInvite(
              { contactEmail: p.contactEmail ?? null, birthYear: p.birthYear ?? null },
              req.trialOn,
              today(),
            );
            if (why)
              throw coded.failedPrecondition("development_api_scouting_not_allowed_now", why);
            return { ...p };
          });
          let leadId = prospect.leadId ?? null;
          if (!leadId) {
            const [first, ...last] = (
              prospect.contactName ?? `Parent of ${prospect.firstName}`
            ).split(" ");
            try {
              const lead = await people.createLead({
                idempotencyKey: `trial-invite-${req.idempotencyKey}`,
                source: "event",
                sourceDetail: `Scouting trial invite${req.trialOn ? ` · trial ${req.trialOn}` : ""}`,
                contact: {
                  firstName: first ?? "Parent",
                  lastName: last.join(" ") || prospect.lastName,
                  email: prospect.contactEmail ?? null,
                },
                child: { firstName: prospect.firstName, dateOfBirth: null },
                sportKey: prospect.sportKey,
                marketingConsent: false,
                followUpOn: req.trialOn,
                note: `Invited to a trial from scouting (${prospect.currentClub ?? "no club"}).`,
              });
              leadId = lead.id;
            } catch (e) {
              if ((e as { code?: string }).code !== "permission_denied") throw e;
            }
          }
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await context(em, a);
            const p = (await em.findOne(ProspectRow, { id: req.prospectId as never }))!;
            p.invitedAt = new Date();
            p.trialOn = req.trialOn;
            p.leadId = leadId;
            await em.flush();
            return prospectView(ctx, p, await em.find(WatchListRow, {}));
          });
          await recordAudit(a, a.tenantID, {
            action: "prospect.invited",
            scopePath: rootOf(a),
            target: { type: "prospect", id: out.id, label: `${out.firstName} ${out.lastName}` },
            changes: [
              { field: "trialOn", after: req.trialOn, class: "internal" },
              { field: "leadId", after: leadId, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);
