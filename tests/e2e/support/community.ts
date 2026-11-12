import { randomBytes } from "node:crypto";

import { expect } from "@playwright/test";

import { asRecord } from "../api/support/api-client";
import { signInAs, type Session } from "../api/support/personas";

/*
 * Staging for the academy community's end-to-end specs (spec 055), through the community HTTP
 * endpoints of the REAL local backend (`encore run`, seeded; the community module is on by default
 * in development, the video provider is the local fake). Sessions come from the local-only
 * POST /dev/sign-in; tenant and scope are never request parameters beyond the audience a post is
 * addressed to (the server checks it against the caller's reach).
 *
 * Two release-gate facts the demo seed does not have: a moderation contact (a setting) and
 * someone on the safeguarding lead rota (the seed's owner and branch manager hold it).
 */

export const COMMUNITY_PERSONAS = {
  /** Academy owner: moderates AND is on the safeguarding lead rota (`community.oversee`). */
  lead: "reem@elite.academy",
  /** Admin: moderates, is not on the rota — the "moderator only" view of a child-safety item. */
  moderator: "farah@elite.academy",
  /** Head coach: posts to his teams. */
  author: "omar@elite.academy",
  /** A second coach on the same team: takes over when the head coach hits the post rate limit. */
  author2: "daniel@elite.academy",
  /** Guardian: reads and reports. */
  reporter: "sara@elite.academy",
} as const;

export type CommunityRole = keyof typeof COMMUNITY_PERSONAS;

export const MODERATION_CONTACT_KEY = "community.moderationContact";
export const MODERATION_CONTACT = "safeguarding@e2e-academy.example";

/** A body no other row can share, so a spec finds exactly its own post. */
export const sentinel = (topic: string) =>
  `sentinel-${topic}-${randomBytes(4).toString("hex")}-never-printed`;

export interface Staged {
  sessions: Record<CommunityRole, Session>;
  /** The team the author posts to (also in the reporter's reach). */
  teamPath: string;
}

export async function stage(): Promise<Staged> {
  const [lead, moderator, author, author2, reporter] = await Promise.all(
    (Object.values(COMMUNITY_PERSONAS) as string[]).map((email) => signInAs(email)),
  );
  const sessions = {
    lead: lead!,
    moderator: moderator!,
    author: author!,
    author2: author2!,
    reporter: reporter!,
  };
  // `encore run` answers 502 / 503 while it recompiles after a source change: wait it out.
  await expect
    .poll(async () => (await sessions.lead.client.get("/community/readiness")).status, {
      timeout: 180_000,
    })
    .toBeLessThan(500);
  await setModerationContact(sessions, MODERATION_CONTACT);
  for (const s of Object.values(sessions)) {
    const r = await s.client.post("/community/rules/accept", { version: 1 });
    expect(r.status, `${s.email} accepts the community rules`).toBe(200);
  }
  const home = asRecord((await sessions.author.client.get("/community/home")).json);
  const paths = Array.isArray(home.postPaths) ? (home.postPaths as string[]) : [];
  expect(paths.length, "the author can post somewhere (release gate open)").toBeGreaterThan(0);
  // The reporter (a guardian) sees the first team that the author posts to: U10 Boys in the seed.
  const teamPath = paths.find((p) => p.endsWith("tea_u10")) ?? paths[0]!;
  return { sessions, teamPath };
}

/** Set (or clear, with "") the academy's moderation contact, as the owner. */
export async function setModerationContact(
  sessions: Pick<Record<CommunityRole, Session>, "lead">,
  value: string,
) {
  const r = await sessions.lead.client.put("/settings/values", {
    scope: "tenant",
    key: MODERATION_CONTACT_KEY,
    value,
  });
  expect(r.status, `set ${MODERATION_CONTACT_KEY}: ${r.code ?? ""} ${r.message ?? ""}`).toBe(200);
}

/** A published text post by the author. Returns its public id. */
export async function publishPost(s: Staged, body: string, over: Record<string, unknown> = {}) {
  // Posting is rate limited per member (10 an hour): a second coach takes over on a 429.
  for (const who of [s.sessions.author, s.sessions.author2]) {
    const r = await who.client.post("/community/posts", {
      scopePath: s.teamPath,
      body,
      noAthletesConfirmed: true,
      ...over,
    });
    if (r.status === 429) continue;
    expect(r.status, `createPost: ${r.code ?? ""} ${r.message ?? ""}`).toBe(200);
    return String(asRecord(r.json).id);
  }
  throw new Error("both coaches are rate limited: wait an hour or restart the local backend");
}

/** A moderation decision, as `role` (the server decides whether it is allowed). */
export async function decide(
  s: Staged,
  role: CommunityRole,
  targetId: string,
  action: "approve" | "remove" | "restore" | "close" | "escalate",
  reason?: string,
) {
  const r = await s.sessions[role].client.post("/community/moderation/decisions", {
    targetType: "post",
    targetId,
    action,
    ...(reason ? { reason } : {}),
  });
  expect(r.status, `${role} ${action}: ${r.code ?? ""} ${r.message ?? ""}`).toBe(200);
}

/** The reporter reports a post (or a live stream); the server decides what is held. */
export async function report(
  s: Staged,
  targetType: "post" | "live" | "comment",
  targetId: string,
  reason: "inappropriate" | "child_safety" | "bullying" | "spam" | "other",
  note?: string,
) {
  const r = await s.sessions.reporter.client.post("/community/reports", {
    targetType,
    targetId,
    reason,
    ...(note ? { note } : {}),
  });
  expect(r.status, `report: ${r.code ?? ""} ${r.message ?? ""}`).toBe(200);
  return asRecord(r.json);
}

/** The moderation queue as a role sees it (the server's answer, `actions` included). */
export async function queueFor(s: Staged, role: CommunityRole) {
  const r = await s.sessions[role].client.get("/community/moderation");
  expect(r.status).toBe(200);
  const items = asRecord(r.json).items;
  return (Array.isArray(items) ? items : []).map(asRecord);
}

/** The author's own view of one post (state, hold reason). */
export async function postFor(s: Staged, role: CommunityRole, id: string) {
  const r = await s.sessions[role].client.get(`/community/posts/${id}`);
  return { status: r.status, post: asRecord(r.json) };
}
