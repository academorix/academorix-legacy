import { fromPublicId, toPublicId } from "@academorix/db";
import {
  describeAudience,
  notificationIntent,
  type AnnouncementPersona,
  type NotificationChannel,
} from "@academorix/domain";
import { iam, people, scheduling, tenancy } from "~encore/clients";

import { can } from "../../lib/authz";
import type { ActionContext, Caller } from "../../lib/kit/action";
import { namesOf, read } from "./context";
import { academyOf, deliverIntent, recipientLocale } from "./core";
import { AnnouncementRow } from "./entities";
import { ANNOUNCEMENT_PERSONA_LABELS } from "./templates";
import type { AnnouncementWire, AudienceOptionsWire } from "./wire";

/*
 * Announcements: the audience helpers the composer, the preview and the send share, the fan-out,
 * and the handlers of `adminAudienceOptions` and `announcements`. The generated api.ts calls the
 * handlers; `previewAudience`, `sendAnnouncement` and the scheduled release (`runDeliveries`) stay
 * hand-written in endpoints.ts and use the exports below.
 */

const COACH_ROLES = new Set(["coach", "head_coach", "assistant_coach"]);
function personaOf(role: string | null): AnnouncementPersona | null {
  if (!role) return null;
  if (role === "guardian") return "guardian";
  if (role === "athlete") return "athlete";
  if (COACH_ROLES.has(role)) return "coach";
  return "staff";
}

/** Scopes (tenancy) and active teams (the schedule board) an announcement can target. */
async function audienceDirectory(): Promise<{
  scopes: { id: string; name: string; kind: string; path: string }[];
  teams: {
    id: string;
    name: string;
    branchScopeId: string;
    branchName: string;
    sportKey: string;
  }[];
}> {
  const ctx = await tenancy.context();
  const scopes = ctx.scopes
    .filter((x) => x.status !== "archived" && x.type !== "team")
    .map((x) => ({ id: x.id, name: x.name, kind: x.type, path: x.path }));
  const scopeName = new Map(scopes.map((x) => [x.id, x.name]));
  let teams: Awaited<ReturnType<typeof audienceDirectory>>["teams"] = [];
  try {
    const now = Date.now();
    const board = await scheduling.scheduleBoard({
      from: new Date(now).toISOString(),
      to: new Date(now + 86_400_000).toISOString(),
    });
    const branchName = new Map(board.branches.map((b) => [b.scopeId, b.name]));
    teams = board.teams.map((t) => ({
      id: t.id,
      name: t.name,
      branchScopeId: t.branchScopeId,
      branchName: branchName.get(t.branchScopeId) ?? scopeName.get(t.branchScopeId) ?? "",
      sportKey: t.sportKey,
    }));
  } catch {
    teams = [];
  }
  return { scopes, teams };
}

/** Scope + team names for `describeAudience` ("Guardians in U12 Lions"). */
export async function audienceNames(): Promise<Record<string, string>> {
  try {
    const d = await audienceDirectory();
    return Object.fromEntries([
      ...d.scopes.map((x) => [x.id, x.name]),
      ...d.teams.map((x) => [x.id, x.name]),
    ]);
  } catch {
    return {};
  }
}

export interface AudienceWire {
  scopeIds: string[];
  teamIds: string[];
  personas: string[];
}

/**
 * Recipients: grants (iam) of the chosen personas at / under the chosen scopes (guardian and
 * athlete grants sit on the academy root, so they count for "whole academy"); team audiences go
 * through the roster (people) and the guardian links this service keeps.
 */
export async function resolveAudience(
  a: Caller,
  audience: AudienceWire,
): Promise<{ userIds: string[]; byPersona: Record<string, number> }> {
  const personas = new Set(
    (audience.personas.length
      ? audience.personas
      : ["guardian", "athlete", "coach", "staff"]) as AnnouncementPersona[],
  );
  const paths = await Promise.all(
    audience.scopeIds.map(async (id) => (await tenancy.resolveScope({ scopeId: id })).path),
  );
  const users = new Map<string, AnnouncementPersona>();
  if (audience.teamIds.length === 0) {
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const r = await iam.listGrants({ cursor, limit: 100 });
      for (const g of r.items) {
        const p = personaOf(g.role);
        if (!p || !personas.has(p)) continue;
        const under =
          paths.length === 0 ||
          paths.some((x) => g.scopePath === x || g.scopePath.startsWith(`${x}.`));
        const familyAtRoot = (p === "guardian" || p === "athlete") && paths.length === 0;
        if (under || familyAtRoot) users.set(g.subjectUserId, p);
      }
      if (!r.nextCursor) break;
      cursor = r.nextCursor;
    }
  } else if (personas.has("guardian")) {
    const athleteIds: string[] = [];
    for (const teamId of audience.teamIds)
      athleteIds.push(...(await people.teamRoster({ teamId })).roster.map((x) => x.athleteId));
    if (athleteIds.length)
      await read(a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const rows = await em.execute<{ user_id: string }[]>(
          `SELECT DISTINCT user_id::text AS user_id FROM guardian_links WHERE tenant_id = ?::uuid AND athlete_id = ANY(?::uuid[])`,
          [tenantUuid, `{${athleteIds.map((x) => fromPublicId("athlete", x)).join(",")}}`],
        );
        for (const r of rows) users.set(toPublicId("user", r.user_id), "guardian");
      });
  }
  const byPersona: Record<string, number> = { guardian: 0, athlete: 0, coach: 0, staff: 0 };
  for (const p of users.values()) byPersona[p] = (byPersona[p] ?? 0) + 1;
  return { userIds: [...users.keys()], byPersona };
}

export async function fanOut(
  tenantId: string,
  ann: {
    id: string;
    title: string;
    body: string;
    translations: Record<string, { title: string; body: string }>;
    channels: string[];
    createdAt: Date;
  },
  userIds: string[],
) {
  const translated = Object.keys(ann.translations).length > 0;
  const academy = translated ? await academyOf(tenantId) : null;
  let deliveries = 0;
  for (const userId of userIds) {
    // Each recipient gets their language's translation when there is one.
    const translation = academy
      ? ann.translations[await recipientLocale(tenantId, userId, academy)]
      : undefined;
    const title = translation?.title ?? ann.title;
    const body = translation?.body ?? ann.body;

    const intent = notificationIntent("announcements", "announcement", {
      dedupeKey: `announcement:${ann.id}:${userId}`,
      recipientUserId: userId,
      title,
      body,
      createdAt: ann.createdAt.toISOString(),
      channels: ann.channels as NotificationChannel[],
      data: { announcementId: ann.id },
    });
    const r = await deliverIntent(tenantId, intent);
    deliveries += r.decisions.filter((d) => d.action !== "skip").length;
  }
  return deliveries;
}

/** Body of `adminAudienceOptions` — `GET /notifications/admin/audience/options`: what the composer can target (announcements.send). */
export async function adminAudienceOptionsHandler(_ctx: {
  a: Caller;
}): Promise<AudienceOptionsWire> {
  const d = await audienceDirectory();
  return {
    ...d,
    personas: (Object.keys(ANNOUNCEMENT_PERSONA_LABELS) as AnnouncementPersona[]).map((p) => ({
      persona: p,
      ...ANNOUNCEMENT_PERSONA_LABELS[p],
    })),
  };
}

/**
 * Body of `announcements` — `GET /notifications/announcements`: the announcements feed, sent
 * announcements the caller received (staff who may send see every sent one), pinned first, newest
 * first, at most 50. Scheduled ones appear once the deliveries cron releases them. The names and
 * the caller's language are read after the transaction (`finishAnnouncements`).
 */
export async function announcementsHandler({ a, em }: ActionContext) {
  const all = can(a, "announcements.send", null);
  return em.find(
    AnnouncementRow,
    all
      ? { status: "sent", sendAt: { $lte: new Date() } }
      : {
          status: "sent",
          sendAt: { $lte: new Date() },
          recipientIds: { $contains: [fromPublicId("user", a.userID)] } as never,
        },
    { orderBy: { pinned: "desc", sendAt: "desc" }, limit: 50 },
  );
}

/** After the transaction of `announcements`: authors' names and the caller's language. */
export async function finishAnnouncements(
  rows: Awaited<ReturnType<typeof announcementsHandler>>,
  a: Caller,
): Promise<{ items: AnnouncementWire[] }> {
  const authors = await namesOf(rows.map((r) => r.createdBy as string));
  // The caller reads each announcement in their own language when it was translated.
  const locale = rows.length
    ? await recipientLocale(a.tenantID, a.userID, await academyOf(a.tenantID))
    : "en";
  return {
    items: rows.map((r) => {
      const tr = r.translations?.[locale];
      return {
        id: r.id,
        title: tr?.title ?? r.title,
        body: tr?.body ?? r.body,
        publishedAt: r.sendAt.toISOString(),
        audience: r.audienceLabel ?? describeAudience(r.audience as never),
        author: authors.get(r.createdBy as string) ?? "Academy",
        pinned: r.pinned,
      };
    }),
  };
}
