import { recordingGate, type CameraSession, type RecordingGateDecision } from "@academorix/domain";
import { attendance, config, safety, scheduling } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { coded } from "../../../../../../platform/service-kit/errors";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";

/*
 * What the venue recorder's endpoints share (ACA-2832): the two switches, the server-built caller the box's requests
 * act through, the venue's places and sessions from scheduling, and the consent gate's inputs from attendance and
 * safety. Every read that can fail makes the gate hold (fails closed), never arm.
 */

/** The academy's Ops switch for venue cameras: an operator turns it on per academy. Off everywhere. */
export const CAMERAS_FLAG = "venue.cameras";
/** The platform kill switch: off stops every camera of every academy. Off everywhere. */
export const CAMERAS_KILL_SWITCH = "venue.cameras.available";

/** The name the audit and the server-built caller give the box (it is not a person). */
export const RECORDER_ACTOR = "Venue recorder";

/** Both switches, read on the server for the caller's academy; any failure reads as off. */
export async function camerasOn(a: AuthData): Promise<boolean> {
  const read = (key: string) =>
    config.capabilityFlag({ key }, { authData: a }).then(
      (r) => r.on,
      () => false,
    );
  const [kill, academy] = await Promise.all([read(CAMERAS_KILL_SWITCH), read(CAMERAS_FLAG)]);
  return kill && academy;
}

/** A staff endpoint answers `not_found` while cameras are off for the academy (nothing about them leaks). */
export async function requireCamerasOn(a: AuthData): Promise<void> {
  if (!(await camerasOn(a)))
    throw coded.notFound("facilities_cameras_not_available", "cameras are not available");
}

/**
 * The caller a recorder's request acts through: the academy from the recorder's own row (never from the request),
 * the person who paired it as the user (they are answerable for the box), no grants. Built by the server only.
 */
export function recorderCaller(tenantId: string, pairedBy: string): AuthData {
  return authAs({ tenantID: tenantId, userID: pairedBy, name: RECORDER_ACTOR });
}

/** A place of the academy as the recorder rules see it. */
export interface RecorderPlace {
  id: string;
  kind: string;
  name: string;
  parentId: string | null;
  scopePath: string;
  branchScopeId: string;
}

/** A session as the recorder rules see it, with its team (for the cameras list's line: a team's name, never a title). */
export type RecorderSession = CameraSession & { teamId: string };

/** The academy's places and its sessions overlapping [from, to), from scheduling (as `a`). */
export async function placesAndSessions(
  a: AuthData,
  from: number,
  to: number,
): Promise<{ places: RecorderPlace[]; sessions: RecorderSession[]; timeZone: string }> {
  const occ = await scheduling.occupancy(
    { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    { authData: a },
  );
  return {
    places: occ.resources.map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      parentId: r.parentId ?? null,
      scopePath: r.scopePath,
      branchScopeId: r.branchScopeId,
    })),
    sessions: occ.sessions.map((s) => ({
      id: s.id,
      start: s.start,
      end: s.end,
      resourceIds: s.resourceIds,
      status: s.status,
      teamId: s.teamId,
    })),
    timeZone: occ.timeZone,
  };
}

/** Team names for a cameras list line (names only; a failure leaves the line on its fixed word). */
export async function teamNames(
  a: AuthData,
  teamIds: readonly string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(teamIds)];
  const out = new Map<string, string>();
  if (!ids.length) return out;
  try {
    const { teams } = await scheduling.teamsInfo({ teamIds: ids }, { authData: a });
    for (const t of teams) out.set(t.id, t.name);
  } catch {
    // names are a nicety: the line reads "Session"
  }
  return out;
}

/**
 * The consent gate for one session NOW, decided on the server from attendance (who is observed in) and safety (who
 * of them may be filmed). Ids go in and out of those reads and are never kept: only the decision and its counts
 * leave this function. Any read that fails holds (`unknown`).
 */
export async function gateNow(
  a: AuthData,
  sessionId: string,
  recordingOn: boolean,
  switchesOn: boolean,
): Promise<RecordingGateDecision> {
  if (!switchesOn || !recordingOn)
    return recordingGate({
      switchesOn,
      sessionId,
      recordingOn,
      checkedIn: null,
      consented: null,
    });
  let checkedIn: string[] | null = null;
  let consented: string[] | null = null;
  try {
    const r = await attendance.checkedInAthletesFor({ eventId: sessionId }, { authData: a });
    checkedIn = r.known ? r.athleteIds : null;
  } catch {
    checkedIn = null;
  }
  if (checkedIn && checkedIn.length) {
    try {
      consented = (await safety.filmingConsents({ athleteIds: checkedIn }, { authData: a }))
        .allowed;
    } catch {
      consented = null;
    }
  } else if (checkedIn) consented = [];
  return recordingGate({ switchesOn, sessionId, recordingOn, checkedIn, consented });
}
