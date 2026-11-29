import type { EntityManager } from "@mikro-orm/postgresql";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { MemberRow, type Member } from "../../../database/entities/entities";

/*
 * G-1 (ACA-2244 layer 3): an own login never below 13. A member row of kind "athlete" is a
 * login stored when the thread was made, perhaps while an academy still allowed 8. It counts
 * only while that login still reaches its own athlete: safety answers through
 * services/lib/own-login.ts on the athlete's own date of birth, so a login linked under 13 is
 * no member here (no read, write, notice, frame, file grant, count or export), and is one again
 * from the 13th birthday. Staff, guardian and oversight rows are unchanged; nothing is deleted
 * (the rows are evidence). Paths with no caller (WhatsApp replies, link previews, digests) ask
 * safety as the academy (`asAcademy`).
 */

type Em = EntityManager;
type CallOpts = { authData: AuthData } | undefined;

/** Safety asked as the academy itself, for a path with no caller. */
export const asAcademy = (tenantId: string): CallOpts => ({
  authData: authAs({ tenantID: tenantId, name: "Messaging" }),
});

/**
 * The caller's own member rows (one thread, or all), without a lapsed athlete row.
 * `selfAthleteId` is safety's `relations().selfAthleteId` when the caller already has it.
 */
export async function myMembers(
  em: Em,
  userId: string,
  threadId?: string | null,
  selfAthleteId?: string | null,
  opts?: CallOpts,
): Promise<Member[]> {
  const rows = await em.find(MemberRow, {
    userId: userId as never,
    ...(threadId ? { threadId: threadId as never } : {}),
  });
  if (!rows.some((m) => m.kind === "athlete")) return rows;
  const self =
    selfAthleteId === undefined ? (await safety.relations(opts)).selfAthleteId : selfAthleteId;
  return self ? rows : rows.filter((m) => m.kind !== "athlete");
}

export async function myMember(
  em: Em,
  userId: string,
  threadId: string,
  selfAthleteId?: string | null,
): Promise<Member | null> {
  return (await myMembers(em, userId, threadId, selfAthleteId))[0] ?? null;
}

/** Of these athlete logins, the ones that no longer reach their own athlete. */
export async function lapsedLogins(
  userIds: Iterable<string>,
  opts?: CallOpts,
): Promise<Set<string>> {
  const gone = new Set<string>();
  for (const u of new Set(userIds)) {
    const ctx = await safety.careContext({ guardedBy: u }, opts);
    if (!ctx.athletes.some((x) => x.athleteUserId === u)) gone.add(u);
  }
  return gone;
}

const asked = new WeakMap<readonly Member[], Promise<Set<string>>>();

/**
 * Athlete members under 18 whose stored login no longer reaches their athlete: no notice, frame
 * or file grant. Adults (minor false) can't be under 13 and are not asked. Asked once per
 * member list (a send attaches files, notifies and sends its frame).
 */
export function lapsedAthleteMembers(
  members: readonly Member[],
  opts?: CallOpts,
): Promise<Set<string>> {
  let out = asked.get(members);
  if (!out) {
    out = lapsedLogins(
      members.filter((m) => m.kind === "athlete" && m.minor).map((m) => m.userId as string),
      opts,
    );
    asked.set(members, out);
  }
  return out;
}

/** The members a message reaches: its files' readers (`files.attachFiles`) and its frames. */
export async function reachedMembers(
  members: readonly Member[],
  opts?: CallOpts,
): Promise<string[]> {
  const gone = await lapsedAthleteMembers(members, opts);
  return members.map((m) => m.userId as string).filter((u) => !gone.has(u));
}
