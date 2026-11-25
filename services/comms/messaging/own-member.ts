import type { EntityManager } from "@mikro-orm/postgresql";
import { safety } from "~encore/clients";

import { MemberRow, type Member } from "./entities";

/*
 * G-1 (ACA-2244 layer 3): an own login never below 13. A member row of kind "athlete" is a
 * login stored when the thread was made, perhaps while an academy still allowed 8. It counts
 * only while that login still reaches its own athlete: safety answers through
 * services/lib/own-login.ts on the athlete's own date of birth, so a login linked under 13 is
 * no member here (no read, write or notice), and is one again from the 13th birthday. Staff,
 * guardian and oversight rows are unchanged; nothing is deleted (the rows are evidence).
 */

type Em = EntityManager;

/**
 * The caller's own member rows (one thread, or all), without a lapsed athlete row.
 * `selfAthleteId` is safety's `relations().selfAthleteId` when the caller already has it.
 */
export async function myMembers(
  em: Em,
  userId: string,
  threadId?: string | null,
  selfAthleteId?: string | null,
): Promise<Member[]> {
  const rows = await em.find(MemberRow, {
    userId: userId as never,
    ...(threadId ? { threadId: threadId as never } : {}),
  });
  if (!rows.some((m) => m.kind === "athlete")) return rows;
  const self =
    selfAthleteId === undefined ? (await safety.relations()).selfAthleteId : selfAthleteId;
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

const asked = new WeakMap<readonly Member[], Promise<Set<string>>>();

/**
 * Athlete members under 18 whose stored login no longer reaches their athlete: no notice of a
 * new message and no reader grant on its files. Adults (minor false) can't be under 13 and are
 * not asked. Asked once per member list (a send attaches files and then notifies).
 */
export function lapsedAthleteMembers(members: readonly Member[]): Promise<Set<string>> {
  let out = asked.get(members);
  if (!out) {
    out = (async () => {
      const gone = new Set<string>();
      for (const m of members) {
        if (m.kind !== "athlete" || !m.minor) continue;
        const ctx = await safety.careContext({ guardedBy: m.userId as string });
        if (!ctx.athletes.some((x) => x.athleteUserId === m.userId)) gone.add(m.userId as string);
      }
      return gone;
    })();
    asked.set(members, out);
  }
  return out;
}

/** The members a new message reaches: its files' readers (`files.attachFiles`) and its frame. */
export async function reachedMembers(members: readonly Member[]): Promise<string[]> {
  const gone = await lapsedAthleteMembers(members);
  return members.map((m) => m.userId as string).filter((u) => !gone.has(u));
}

/**
 * A WhatsApp reply has no caller to ask safety with, so an athlete under 18 is left out both
 * ways (fails closed): their reply is dropped and they get no notice of one. Their app is
 * unchanged.
 */
export const minorAthlete = (m: Pick<Member, "kind" | "minor">) => m.kind === "athlete" && m.minor;
