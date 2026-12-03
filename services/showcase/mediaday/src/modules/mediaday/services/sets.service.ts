import { withTenant } from "@academorix/db";
import {
  mediadayReadiness,
  mediadaySetCounts,
  type MediadayAiPortraitAnswer,
  type MediadayLeftOutReason,
  type MediadayPhotoAnswer,
  type MediadayPose,
  type MediadayReadiness,
  type MediadayReferenceSource,
  type MediadaySetStatus,
  type MediadayStudioLook,
  type PortraitStatus,
} from "@academorix/domain";

import { coded } from "#lib/errors";
import {
  AiPortraitAskRow,
  LookVersionRow,
  PortraitJobRow,
  ReferencePhotoRow,
  SetMemberRow,
  TeamSetRow,
  type LookVersionEntity,
  type SetMemberEntity,
  type TeamSetEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { Caller } from "../functions/authz.function";
import { mayOnTeam } from "../functions/sets-authz.function";
import {
  aiPortraitAnswers,
  careOf,
  photoAnswers,
  teamFacts,
  type AthleteFacts,
  type TeamFacts,
} from "../functions/sets-reads.function";
import type { MemberWire, SetRowWire, SetWire } from "../functions/sets-wire.function";

/*
 * Media day sets, read side (ACA-867 slice 2). A set is loaded under the caller's tenant, its team
 * is checked against the caller's grants (outside them the set is `not_found`), and every member's
 * readiness is computed from the answers read NOW (photo consent, AI portrait answer, age, the
 * reference photo), never stored, so a withdrawal shows at once.
 */

export const setNotFound = () => coded.notFound("mediaday_set_not_found", "set not found");

/** The look version currently in use, or null. */
export async function lookInUse(a: { tenantID: string }): Promise<LookVersionEntity | null> {
  return withTenant(await getOrm(), a, (em) => em.findOne(LookVersionRow, { status: "in_use" }));
}

/**
 * The set, when it exists in the caller's academy AND the caller may act on its team with
 * `permission`; otherwise `mediaday_set_not_found` (a team outside the grant is not revealed).
 */
export async function setInReach(
  a: Caller,
  setId: string,
  permission: "mediaday.run" | "mediaday.download",
): Promise<{ set: TeamSetEntity; team: TeamFacts }> {
  const set = await withTenant(await getOrm(), a, (em) =>
    em.findOne(TeamSetRow, { id: setId as never }),
  );
  if (!set) throw setNotFound();
  const team = (await teamFacts([set.teamId as string])).get(set.teamId as string);
  // A team closed since keeps its sets readable to those holding the key over the whole academy.
  const node = team ?? { id: set.teamId as string, name: "", sportKey: "", scopePath: "" };
  if (!node.scopePath || !mayOnTeam(a, permission, node)) throw setNotFound();
  return { set, team: node };
}

interface MemberFacts {
  members: SetMemberEntity[];
  look: LookVersionEntity | null;
  jobs: Map<string, { status: PortraitStatus; credits: number | null }>;
  asked: Map<string, Date>;
  references: Map<string, { source: MediadayReferenceSource; addedAt: Date }>;
}

async function memberFacts(a: Caller, set: TeamSetEntity): Promise<MemberFacts> {
  return withTenant(await getOrm(), a, async (em) => {
    const members = await em.find(
      SetMemberRow,
      { setId: set.id as never },
      { orderBy: { createdAt: "asc", id: "asc" } },
    );
    const athleteIds = members.map((m) => m.athleteId as string);
    const jobIds = members.map((m) => m.jobId as string | null).filter((x): x is string => !!x);
    const [look, jobs, asks, refs] = await Promise.all([
      em.findOne(LookVersionRow, { id: set.lookVersionId as never }),
      jobIds.length ? em.find(PortraitJobRow, { id: { $in: jobIds as never[] } }) : [],
      athleteIds.length
        ? em.find(AiPortraitAskRow, { athleteId: { $in: athleteIds as never[] } })
        : [],
      athleteIds.length
        ? em.find(ReferencePhotoRow, {
            athleteId: { $in: athleteIds as never[] },
            removedAt: null,
          })
        : [],
    ]);
    return {
      members,
      look,
      jobs: new Map(
        jobs.map((j) => [
          j.id as string,
          { status: j.status as PortraitStatus, credits: j.credits ?? null },
        ]),
      ),
      asked: new Map(asks.map((x) => [x.athleteId as string, x.askedAt])),
      references: new Map(
        refs.map((r) => [
          r.athleteId as string,
          { source: r.source as MediadayReferenceSource, addedAt: r.addedAt },
        ]),
      ),
    };
  });
}

/** Every member's answers read now, and their readiness against `minAge`. */
export interface ReadinessRow {
  member: SetMemberEntity;
  athlete: AthleteFacts | null;
  photos: MediadayPhotoAnswer;
  aiPortrait: MediadayAiPortraitAnswer;
  hasReference: boolean;
  readiness: MediadayReadiness;
}

export async function readinessOf(
  members: readonly SetMemberEntity[],
  minAge: number,
  asked: ReadonlySet<string>,
  references: ReadonlySet<string>,
  care: Map<string, AthleteFacts>,
): Promise<ReadinessRow[]> {
  const ids = members.map((m) => m.athleteId as string);
  const [photos, ai] = await Promise.all([photoAnswers(ids), aiPortraitAnswers(ids, asked)]);
  return members.map((m) => {
    const id = m.athleteId as string;
    const athlete = care.get(id) ?? null;
    const p = photos.get(id) ?? "none";
    const q = ai.get(id) ?? "not_asked";
    const hasReference = references.has(id);
    return {
      member: m,
      athlete,
      photos: p,
      aiPortrait: q,
      hasReference,
      readiness: mediadayReadiness({
        // An athlete safety no longer knows (left, erased) is never ready.
        included: m.included && athlete !== null && athlete.status === "active",
        photos: p,
        aiPortrait: q,
        age: athlete?.age ?? null,
        minAge,
        hasReferencePhoto: hasReference,
      }),
    };
  });
}

/** Why a member who was not ready at start gets no job (a closed word on the member). */
export function leftOutReasonFor(r: MediadayReadiness): MediadayLeftOutReason | null {
  switch (r) {
    case "ready":
      return null;
    case "left_out":
      return "coach_left_out";
    case "too_young":
      return "too_young";
    case "no_reference_photo":
      return "no_reference_photo";
    case "waiting_for_family":
    case "photo_consent_refused":
      return "consent_missing";
  }
}

/** The full set, every member's readiness computed now. */
export async function setView(a: Caller, set: TeamSetEntity, team: TeamFacts): Promise<SetWire> {
  const f = await memberFacts(a, set);
  const care = await careOf({
    athleteIds: f.members.map((m) => m.athleteId as string),
    userIds: set.startedBy ? [set.startedBy as string] : [],
  });
  const rows = await readinessOf(
    f.members,
    f.look?.minAge ?? 18,
    new Set(f.asked.keys()),
    new Set(f.references.keys()),
    care.athletes,
  );
  const members: MemberWire[] = rows.map((r) => {
    const id = r.member.athleteId as string;
    const job = r.member.jobId ? (f.jobs.get(r.member.jobId as string) ?? null) : null;
    const ref = f.references.get(id) ?? null;
    return {
      athleteId: id,
      name: r.athlete?.name ?? "",
      age: r.athlete?.age ?? null,
      included: r.member.included,
      leftOutReason: (r.member.leftOutReason as MediadayLeftOutReason | null) ?? null,
      photos: r.photos,
      aiPortrait: r.aiPortrait,
      askedAt: f.asked.get(id)?.toISOString() ?? null,
      referenceSource: ref?.source ?? null,
      referenceAddedAt: ref ? ref.addedAt.toISOString() : null,
      readiness: r.readiness,
      jobId: (r.member.jobId as string | null) ?? null,
      jobStatus: job?.status ?? null,
      credits: job?.credits ?? null,
    };
  });
  return {
    id: set.id as string,
    teamId: set.teamId as string,
    teamName: team.name,
    status: set.status as MediadaySetStatus,
    lookVersion: f.look?.version ?? 0,
    studioLook: (f.look?.studioLook ?? "grey") as MediadayStudioLook,
    pose: set.pose as MediadayPose,
    startedByName: set.startedBy ? (care.names.get(set.startedBy as string) ?? null) : null,
    startedAt: set.startedAt ? set.startedAt.toISOString() : null,
    sentAt: set.sentAt ? set.sentAt.toISOString() : null,
    finishedAt: set.finishedAt ? set.finishedAt.toISOString() : null,
    startsOn: set.startsOn ?? null,
    version: set.version,
    members,
    counts: mediadaySetCounts(rows.map((r) => r.readiness)),
    credits: [...f.jobs.values()].reduce((n, j) => n + (j.credits ?? 0), 0),
  };
}

/** The table rows of some sets (members included, portraits made, credits), no personal data. */
export async function setRows(
  a: Caller,
  sets: readonly TeamSetEntity[],
  teams: ReadonlyMap<string, TeamFacts>,
): Promise<SetRowWire[]> {
  if (!sets.length) return [];
  const setIds = sets.map((s) => s.id as string);
  const { members, jobs } = await withTenant(await getOrm(), a, async (em) => ({
    members: await em.find(SetMemberRow, { setId: { $in: setIds as never[] } }),
    jobs: await em.find(PortraitJobRow, { setId: { $in: setIds as never[] } }),
  }));
  const starters = [...new Set(sets.map((s) => s.startedBy as string | null).filter(Boolean))];
  const names = starters.length
    ? (await careOf({ userIds: starters as string[] })).names
    : new Map<string, string>();
  return sets.map((s) => {
    const id = s.id as string;
    const js = jobs.filter((j) => (j.setId as string | null) === id);
    return {
      id,
      teamId: s.teamId as string,
      teamName: teams.get(s.teamId as string)?.name ?? "",
      status: s.status as MediadaySetStatus,
      startedByName: s.startedBy ? (names.get(s.startedBy as string) ?? null) : null,
      startedAt: s.startedAt ? s.startedAt.toISOString() : null,
      startsOn: s.startsOn ?? null,
      inUse: members.filter((m) => (m.setId as string) === id && m.included).length,
      made: js.filter((j) => j.status === "succeeded").length,
      credits: js.reduce((n, j) => n + (j.credits ?? 0), 0),
    };
  });
}
