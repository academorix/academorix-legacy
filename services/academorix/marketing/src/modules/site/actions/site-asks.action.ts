import { createHash, randomBytes } from "node:crypto";

import {
  SITE_LOCALES,
  notificationIntent,
  staffIntents,
  type NotificationIntent,
  type SiteLocale,
} from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, notifications, people, settings, tenancy } from "~encore/clients";

import { requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { sendIntents } from "#lib/notify-intents";
import { hit } from "#lib/rate-limit";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { inTenant, me, rootOf, type Caller } from "../../campaigns/services/shared.service";
import { MAX_COACHES, SHOW_ME_KEY } from "../services/site-coaches.service";
import { purgeSiteCache } from "../services/site-purge.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The website asks (sites revamp, boards CoachConsent and QuotePermission). Two people's own yes
 * stands behind what the website shows, and only they can give it:
 *
 *   "Ask more staff" (editor, `site.content.edit` behind `sites.builder`)
 *     POST /marketing/site/v2/coaches/ask              ask staff who haven't answered yet (the
 *                                                      chosen refs, else every active staff member
 *                                                      with an account), each at most once a day
 *     GET  /marketing/site/v2/coaches/asks             when each was last asked ("Asked, waiting")
 *
 *   The staff member, in the app (My profile, Website profile)
 *     GET  /marketing/me/website-profile               their answer, since when, surname and bio
 *     PUT  /marketing/me/website-profile               yes / no (their own setting
 *                                                      `marketing.website.showMe`, whose history
 *                                                      is who + when), surname, short bio
 *
 *   "Ask a guardian" (editor)
 *     GET  /marketing/site/v2/quotes/asks              the academy's asks and their answers
 *     POST /marketing/site/v2/quotes/asks              ask one guardian about one quote
 *
 *   The guardian, in the app (the ask, Settings: Your words on the website)
 *     GET  /marketing/me/quote-asks                    their asks here
 *     GET  /marketing/me/quote-asks/:id                one
 *     POST /marketing/me/quote-asks/:id/answer         yes (choosing how to be named) or no
 *     POST /marketing/me/quote-asks/:id/withdraw       take a yes back
 *
 * A yes is the quote's permission record: `{ recordedBy: <guardian usr_…>, recordedAt: <first
 * yes, or the answer that changed how they are named> }`, which the editor copies onto the quote
 * with the attribution (a name change hides a quote placed with the old permission). A yes taken back removes the quote from what
 * visitors get at once (`dropWithdrawnQuotes`, applied when the live site is read) and the site
 * cache is purged; a quotes section left empty is hidden. Notifications carry the ask's id only:
 * never the quote, a name or a child. Tenant always from the session; the guardian and staff
 * member only ever reach their own rows.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** Per academy: an editor pressing Ask over and over can't flood staff or guardians. */
const ASK_RULE = { bucket: "site-asks", max: 60, windowMs: 3_600_000 };
/** Per member answering: a runaway client only. */
const ANSWER_RULE = { bucket: "site-ask-answer", max: 60, windowMs: 600_000 };
/** A staff member or guardian is asked again at most once a day. */
const ASK_AGAIN_MS = 24 * 3_600_000;
/** Staff asked per press (the roster is read in full, the ask is capped). */
export const MAX_STAFF_ASKED = 100;

export const QUOTE_LIMIT = 400;
export const SOURCE_LIMIT = 120;
export const TEAM_LIMIT = 80;
export const BIO_LIMIT = 160;

const STAFF_REF = /^stf_[A-Za-z0-9]{6,40}$/;
const ASK_ID = /^qas_[A-Za-z0-9_-]{12}$/;

export type QuoteAskStatus = "asked" | "yes" | "no" | "withdrawn";
export type QuoteNameAs = "full" | "short" | "role";
const NAME_AS: readonly QuoteNameAs[] = ["full", "short", "role"];

type SiteText = Partial<Record<SiteLocale, string>>;

/**
 * A consent is a person's own act: the three personal writes (my website profile, answering a quote
 * ask, taking a yes back) are refused inside a support session and with an API key, whoever holds
 * the session or the key. (The guard that records support access is not mounted on this service.)
 */
const personal = (): Caller => {
  const a = me();
  if (a.actingFor)
    throw coded.permissionDenied(
      "identity_not_available_in_support_session",
      "not available in a support session",
    );
  if (a.apiKeyAccess)
    throw coded.permissionDenied("api_key_not_allowed", "an API key can't answer for a person");
  return a;
};

const editor = (): Caller => {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
};

async function requireBuilder(): Promise<void> {
  if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
    throw coded.failedPrecondition(
      "marketing_website_editor_is_not_available",
      "The Website editor isn't available for this academy",
    );
}

const userUuid = (a: Caller) => fromPublicId("user", a.userID);
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const clean = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

// ───────────────────────────── staff: "Ask more staff" ─────────────────────────────

export interface SiteCoachAskWire {
  /** The `stf_…` ref asked. */
  ref: string;
  askedAt: string;
}

/**
 * `POST /marketing/site/v2/coaches/ask` — ask staff to say whether they may be shown on the
 * website. Only people who haven't answered (yes or no is theirs; nobody is asked twice about an
 * answer they gave) and weren't asked in the last day; the editor's chosen refs when given, else
 * every active staff member with an account. Answers how many were asked now and how many are
 * still waiting from an earlier ask.
 */
export const askSiteCoaches = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/coaches/ask",
  },
  async (req: Idem & { refs?: string[] }): Promise<{ asked: number; waiting: number }> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      await hit(sendLimits, ASK_RULE, a.tenantID);
      const chosen = [
        ...new Set(
          (Array.isArray(req.refs) ? req.refs : []).map(String).filter((r) => STAFF_REF.test(r)),
        ),
      ].slice(0, MAX_COACHES);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "askSiteCoaches",
          key: req.idempotencyKey,
        },
        async () => {
          const staff = chosen.length
            ? (await tenancy.siteStaff({ tenantId: a.tenantID, refs: chosen })).staff
            : (await tenancy.siteStaffRoster({ tenantId: a.tenantID })).staff;
          const candidates = staff.slice(0, MAX_STAFF_ASKED);
          if (!candidates.length) return { asked: 0, waiting: 0 };
          const answered = new Set<string>();
          for (let i = 0; i < candidates.length; i += 50) {
            const { answers } = await settings.memberAnswers({
              tenantId: a.tenantID,
              key: SHOW_ME_KEY,
              userIds: candidates.slice(i, i + 50).map((s) => s.userId),
            });
            for (const x of answers) if (typeof x.value === "boolean") answered.add(x.userId);
          }
          const open = candidates.filter((s) => !answered.has(s.userId));
          if (!open.length) return { asked: 0, waiting: 0 };
          const askedNow = await inTenant(a, async (em) => {
            const out: string[] = [];
            for (const s of open) {
              const rows = await em.execute<{ user_id: string }[]>(
                `INSERT INTO site_coach_asks (tenant_id, user_id, staff_ref, asked_by)
                 VALUES (?::uuid, ?::uuid, ?, ?::uuid)
                 ON CONFLICT (tenant_id, user_id) DO UPDATE
                   SET asked_at = now(), asked_by = EXCLUDED.asked_by,
                       staff_ref = EXCLUDED.staff_ref, times = site_coach_asks.times + 1
                   WHERE site_coach_asks.asked_at < now() - make_interval(secs => ?)
                 RETURNING user_id::text AS user_id`,
                [tid(em), fromPublicId("user", s.userId), s.ref, userUuid(a), ASK_AGAIN_MS / 1000],
              );
              if (rows.length) out.push(s.userId);
            }
            return out;
          });
          if (askedNow.length) {
            const at = new Date().toISOString();
            const day = at.slice(0, 10);
            await sendIntents(
              (r, o) => notifications.emitIntents(r, o),
              askedNow.flatMap((userId) =>
                staffIntents({
                  kind: "website_profile_asked",
                  recordId: `${day}:${userId}`,
                  data: { askId: `ska_${randomBytes(9).toString("base64url")}` },
                  recipientUserIds: [userId],
                  at,
                }),
              ),
              "marketing.site-asks",
            );
            await recordAudit(a, a.tenantID, {
              action: "site.coaches_asked",
              scopePath: rootOf(a),
              target: { type: "site", id: "website", label: "Website" },
              changes: [{ field: "asked", before: null, after: askedNow.length, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          }
          return { asked: askedNow.length, waiting: open.length - askedNow.length };
        },
      );
    }),
);

/** `GET /marketing/site/v2/coaches/asks` — when each staff member was last asked. */
export const siteCoachAsks = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/v2/coaches/asks",
  },
  async (): Promise<{ asks: SiteCoachAskWire[] }> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const rows = await inTenant(a, (em) =>
        em.execute<{ staff_ref: string; asked_at: Date }[]>(
          `SELECT staff_ref, asked_at FROM site_coach_asks WHERE tenant_id = ?::uuid
            ORDER BY asked_at DESC LIMIT 500`,
          [tid(em)],
        ),
      );
      return { asks: rows.map((r) => ({ ref: r.staff_ref, askedAt: iso(r.asked_at)! })) };
    }),
);

// ───────────────────────────── the staff member's own Website profile ─────────────────────────

export interface WebsiteProfileWire {
  /** Their `stf_…` record. */
  ref: string;
  firstName: string;
  surname: string;
  /** The role title on their staff record ("Head football coach"). */
  title: string;
  /** Their own answer: true shown, false said no, null never answered. */
  shows: boolean | null;
  /** When they gave it. */
  since: string | null;
  /** When the academy last asked them; null when never. */
  askedAt: string | null;
  showSurname: boolean;
  bio: string;
  /** Whether they have an APPROVED official photo (the one the website shows). */
  hasOfficialPhoto: boolean;
  /** The website's address families see ("elitesports.sites.academorix.com"); null when none. */
  host: string | null;
}

interface ProfileRow {
  show_surname: boolean;
  bio: string;
}

async function profileOf(a: Caller): Promise<WebsiteProfileWire> {
  const { staff } = await tenancy.siteStaffSelf({ tenantId: a.tenantID, userId: a.userID });
  if (!staff)
    throw coded.notFound(
      "marketing_website_profile_not_found",
      "Only staff of this academy have a website profile",
    );
  const [answers, photos, hosts, rows] = await Promise.all([
    settings.memberAnswers({ tenantId: a.tenantID, key: SHOW_ME_KEY, userIds: [a.userID] }),
    tenancy
      // The coach's own view (ACA-683): their own approved photo counts before the notice line.
      .siteStaffPhotos({ tenantId: a.tenantID, staffIds: [staff.ref], viewerUserId: a.userID })
      .catch(() => ({ staffIds: [] as string[] })),
    tenancy.academySiteHosts({ tenantId: a.tenantID }).catch(() => ({ primary: null })),
    inTenant(a, async (em) => ({
      profile: (
        await em.execute<ProfileRow[]>(
          `SELECT show_surname, bio FROM site_coach_profiles
            WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
          [tid(em), userUuid(a)],
        )
      )[0],
      ask: (
        await em.execute<{ asked_at: Date }[]>(
          `SELECT asked_at FROM site_coach_asks WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
          [tid(em), userUuid(a)],
        )
      )[0],
    })),
  ]);
  const x = answers.answers[0];
  const shows = x && typeof x.value === "boolean" ? x.value : null;
  return {
    ref: staff.ref,
    firstName: staff.firstName,
    surname: staff.surname,
    title: staff.title,
    shows,
    since: shows === null ? null : (x?.at ?? null),
    askedAt: iso(rows.ask?.asked_at),
    showSurname: rows.profile?.show_surname ?? false,
    bio: rows.profile?.bio ?? "",
    hasOfficialPhoto: photos.staffIds.includes(staff.ref),
    host: hosts.primary ?? null,
  };
}

/** `GET /marketing/me/website-profile` — the caller's own Website profile (staff only). */
export const myWebsiteProfile = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/me/website-profile",
  },
  async (): Promise<WebsiteProfileWire> => guard(async () => profileOf(me())),
);

/**
 * `PUT /marketing/me/website-profile` — the staff member's own answer and what they show besides
 * their first name, role and official photo. Only the member can write it (it is their own
 * setting); the academy is told by the coaches' chips. Audited with the switches only, never the
 * bio's words.
 */
export const saveMyWebsiteProfile = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/me/website-profile",
  },
  async (
    req: Idem & { shows: boolean; showSurname?: boolean; bio?: string },
  ): Promise<WebsiteProfileWire> =>
    guard(async () => {
      const a = personal();
      if (typeof req.shows !== "boolean")
        throw coded.invalidArgument("marketing_site_ask_invalid", "say yes or no");
      const bio = req.bio === undefined ? undefined : clean(req.bio, BIO_LIMIT + 1);
      if (bio !== undefined && bio.length > BIO_LIMIT)
        throw coded.invalidArgument(
          "marketing_site_ask_invalid",
          `a short bio is at most ${BIO_LIMIT} characters`,
        );
      await hit(sendLimits, ANSWER_RULE, `${a.tenantID}:${a.userID}`);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `saveMyWebsiteProfile:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const before = await profileOf(a);
          if (before.shows !== req.shows)
            await settings.putValue({
              idempotencyKey: `${req.idempotencyKey}:show-me`.slice(0, 128),
              scope: "user",
              key: SHOW_ME_KEY,
              value: req.shows,
            });
          const showSurname = req.showSurname ?? before.showSurname;
          const nextBio = bio ?? before.bio;
          if (showSurname !== before.showSurname || nextBio !== before.bio)
            await inTenant(a, (em) =>
              em.execute(
                `INSERT INTO site_coach_profiles (tenant_id, user_id, show_surname, bio, updated_at)
                 VALUES (?::uuid, ?::uuid, ?, ?, now())
                 ON CONFLICT (tenant_id, user_id) DO UPDATE
                   SET show_surname = EXCLUDED.show_surname, bio = EXCLUDED.bio, updated_at = now()`,
                [tid(em), userUuid(a), showSurname, nextBio],
              ),
            );
          const changes: { field: string; before: unknown; after: unknown; class: "public" }[] = [
            { field: "shows", before: before.shows, after: req.shows, class: "public" as const },
            {
              field: "showSurname",
              before: before.showSurname,
              after: showSurname,
              class: "public" as const,
            },
          ].filter((c) => c.before !== c.after);
          // The bio's words never reach the audit log: only that it changed.
          if (nextBio !== before.bio)
            changes.push({ field: "bio", before: null, after: null, class: "public" as const });
          if (changes.length)
            await recordAudit(a, a.tenantID, {
              action: "site.coach_profile_saved",
              scopePath: rootOf(a),
              target: { type: "site", id: before.ref, label: "Website profile" },
              changes,
              idempotencyKey: req.idempotencyKey,
            });
          // The coaches' chips and the live site follow the answer; surname and bio show at once.
          if (changes.length) await purgeSiteCache(a.tenantID);
          return profileOf(a);
        },
      );
    }),
);

/**
 * What staff members chose besides their answer (surname, short bio), for site-coaches.ts to
 * fold into a shown coach's card. Read as the system for one academy; absent = nothing chosen.
 */
export async function coachProfiles(
  em: EntityManager,
  userIds: readonly string[],
): Promise<Map<string, { showSurname: boolean; bio: string }>> {
  const uuids = userIds.flatMap((u) => tryFromPublicId("user", u) ?? []);
  if (!uuids.length) return new Map();
  const rows = await em.execute<{ user_id: string; show_surname: boolean; bio: string }[]>(
    `SELECT user_id::text AS user_id, show_surname, bio FROM site_coach_profiles
      WHERE tenant_id = ?::uuid AND user_id = ANY(?::uuid[])`,
    [tid(em), `{${uuids.join(",")}}`],
  );
  return new Map(
    rows.map((r) => [toPublicId("user", r.user_id), { showSurname: r.show_surname, bio: r.bio }]),
  );
}

// ───────────────────────────── guardians: "Ask a guardian" ─────────────────────────────

interface QuoteRow {
  id: string;
  guardian_id: string;
  quote: string;
  source: string | null;
  team: string | null;
  status: QuoteAskStatus;
  name_as: QuoteNameAs | null;
  permission_at: Date | null;
  events: QuoteAskEvent[];
  asked_by: string;
  asked_at: Date;
  answered_at: Date | null;
  withdrawn_at: Date | null;
}

const QUOTE_COLUMNS = `id, guardian_id::text AS guardian_id, quote, source, team, status, name_as,
  permission_at, events, asked_by::text AS asked_by, asked_at, answered_at, withdrawn_at`;

export interface QuoteAskEvent {
  event: "asked" | "yes" | "no" | "withdrawn";
  at: string;
  nameAs?: QuoteNameAs;
}

/** The permission record a yes gives the quote (what the editor copies onto it). */
export interface QuotePermissionWire {
  recordedBy: string;
  recordedAt: string;
}

/** The editor's view of an ask: never the guardian's name unless they chose to be named. */
export interface SiteQuoteAskWire {
  id: string;
  quote: string;
  source: string | null;
  status: QuoteAskStatus;
  askedAt: string;
  answeredAt: string | null;
  withdrawnAt: string | null;
  /** How the guardian chose to be named, in each language; null until a yes. */
  attribution: SiteText | null;
  /** Set while the answer is yes: copy it onto the quote. */
  permission: QuotePermissionWire | null;
}

/** The guardian's own view of an ask. */
export interface MyQuoteAskWire {
  id: string;
  quote: string;
  source: string | null;
  status: QuoteAskStatus;
  nameAs: QuoteNameAs | null;
  /** The three ways to be named, as the guardian sees them before choosing. */
  names: { firstName: string; surname: string; team: string | null };
  askedAt: string;
  answeredAt: string | null;
  withdrawnAt: string | null;
  /** First yes: "since 14 Nov 2026". */
  since: string | null;
  history: QuoteAskEvent[];
  /** The website's address; null when none. */
  host: string | null;
}

/**
 * How a guardian is named on the website, per language (glossary draft 1; English "guardian", Arabic
 * "وليّ أمر", Russian "родитель" are the shipped ones). The comma is the language's own.
 */
const GUARDIAN_WORD: Record<SiteLocale, string> = {
  en: "guardian",
  ar: "وليّ أمر",
  hi: "अभिभावक",
  ur: "سرپرست",
  bn: "অভিভাবক",
  ml: "രക്ഷിതാവ്",
  fil: "tagapag-alaga",
  fa: "سرپرست",
  ru: "родитель",
  "zh-Hans": "家长",
  fr: "responsable légal",
  es: "tutor legal",
  "pt-BR": "responsável",
  de: "Erziehungsberechtigte:r",
  tr: "veli",
};
/** The role shown without a name ("A guardian"): English has an article, the others do not. */
const GUARDIAN_ROLE: Partial<Record<SiteLocale, string>> = { en: "A guardian" };
/** What joins a name and a role: the language's comma and a space (Chinese: the full-width comma alone). */
const SEP: Partial<Record<SiteLocale, string>> = {
  ar: "، ",
  ur: "، ",
  fa: "، ",
  "zh-Hans": "，",
};
const upper = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

/** How a guardian is named on the website, in each language (pure; exported for tests). */
export function attributionOf(
  nameAs: QuoteNameAs,
  names: { firstName: string; surname: string; team: string | null },
): SiteText {
  const first = names.firstName.trim();
  const last = names.surname.trim();
  const team = names.team?.trim() || null;
  const each = (f: (l: SiteLocale, sep: string) => string): SiteText =>
    Object.fromEntries(SITE_LOCALES.map((l) => [l, f(l, SEP[l] ?? ", ")])) as SiteText;
  if (nameAs === "role" || !first)
    return each((l, sep) => {
      const role = GUARDIAN_ROLE[l] ?? upper(GUARDIAN_WORD[l]);
      return team ? `${role}${sep}${team}` : role;
    });
  const name =
    nameAs === "full"
      ? [first, last].filter(Boolean).join(" ")
      : last
        ? `${first} ${last[0]}.`
        : first;
  return each((l, sep) => `${name}${sep}${GUARDIAN_WORD[l]}`);
}

const permissionOf = (r: QuoteRow): QuotePermissionWire | null =>
  r.status === "yes" && r.permission_at
    ? { recordedBy: toPublicId("user", r.guardian_id), recordedAt: iso(r.permission_at)! }
    : null;

/** A guardian's first name and surname as the academy keeps them (people), or blanks. */
async function guardianNames(userId: string): Promise<{ firstName: string; surname: string }> {
  try {
    const { users } = await people.billingNames({ athleteIds: [], userIds: [userId] });
    const parts = (users[0]?.name ?? "").trim().split(/\s+/).filter(Boolean);
    return { firstName: parts[0] ?? "", surname: parts.slice(1).join(" ") };
  } catch (e) {
    warn("site asks: guardian name unreadable", {
      code: (e as { code?: string }).code ?? "unknown",
    });
    return { firstName: "", surname: "" };
  }
}

const editorView = async (r: QuoteRow): Promise<SiteQuoteAskWire> => ({
  id: r.id,
  quote: r.quote,
  source: r.source,
  status: r.status,
  askedAt: iso(r.asked_at)!,
  answeredAt: iso(r.answered_at),
  withdrawnAt: iso(r.withdrawn_at),
  attribution:
    r.status === "yes" && r.name_as
      ? attributionOf(r.name_as, {
          ...(r.name_as === "role"
            ? { firstName: "", surname: "" }
            : await guardianNames(toPublicId("user", r.guardian_id))),
          team: r.team,
        })
      : null,
  permission: permissionOf(r),
});

/** `GET /marketing/site/v2/quotes/asks` — the academy's asks, newest first. */
export const siteQuoteAsks = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/v2/quotes/asks",
  },
  async (): Promise<{ asks: SiteQuoteAskWire[] }> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const rows = await inTenant(a, (em) =>
        em.execute<QuoteRow[]>(
          `SELECT ${QUOTE_COLUMNS} FROM site_quote_asks WHERE tenant_id = ?::uuid
            ORDER BY asked_at DESC LIMIT 200`,
          [tid(em)],
        ),
      );
      const asks: SiteQuoteAskWire[] = [];
      for (const r of rows) asks.push(await editorView(r));
      return { asks };
    }),
);

/**
 * `POST /marketing/site/v2/quotes/asks` — ask one guardian of this academy whether their words
 * may be quoted. `athleteId` (one of their children) picks the team named in the role-only
 * attribution; the child is never named. A guardian is asked at most once a day.
 */
export const askSiteQuote = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/quotes/asks",
  },
  async (
    req: Idem & { guardianId: string; quote: string; source?: string; athleteId?: string },
  ): Promise<SiteQuoteAskWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const quote = clean(req.quote, QUOTE_LIMIT + 1);
      if (!quote || quote.length > QUOTE_LIMIT)
        throw coded.invalidArgument(
          "marketing_site_ask_invalid",
          `a quote is 1 to ${QUOTE_LIMIT} characters`,
        );
      const source = clean(req.source, SOURCE_LIMIT) || null;
      const guardianUuid = tryFromPublicId("user", String(req.guardianId ?? ""));
      if (!guardianUuid) throw coded.notFound("marketing_guardian_not_found", "guardian not found");
      await hit(sendLimits, ASK_RULE, a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "askSiteQuote",
          key: req.idempotencyKey,
        },
        async () => {
          const guardianId = toPublicId("user", guardianUuid);
          const { links } = await people.guardianChildrenInternal({
            tenantId: a.tenantID,
            userId: guardianId,
          });
          const live = links.filter((l) => l.active);
          // Not a guardian here: the same answer as an unknown id (no existence leak).
          if (!live.length)
            throw coded.notFound("marketing_guardian_not_found", "guardian not found");
          const child =
            (req.athleteId && live.find((l) => l.athleteId === req.athleteId)?.athleteId) ||
            live[0]!.athleteId;
          let team: string | null = null;
          try {
            const { athletes } = await people.billingNames({ athleteIds: [child], userIds: [] });
            team = clean(athletes[0]?.teamName, TEAM_LIMIT) || null;
          } catch {
            team = null;
          }
          const id = `qas_${randomBytes(9).toString("base64url")}`;
          const now = new Date();
          const row = await inTenant(a, async (em) => {
            const [recent] = await em.execute<{ n: number }[]>(
              `SELECT count(*)::int AS n FROM site_quote_asks
                WHERE tenant_id = ?::uuid AND guardian_id = ?::uuid
                  AND asked_at > now() - make_interval(secs => ?)`,
              [tid(em), guardianUuid, ASK_AGAIN_MS / 1000],
            );
            if ((recent?.n ?? 0) > 0)
              throw coded.failedPrecondition(
                "marketing_guardian_asked_today",
                "This guardian was asked today. You can ask again tomorrow.",
              );
            const [r] = await em.execute<QuoteRow[]>(
              `INSERT INTO site_quote_asks
                 (tenant_id, id, guardian_id, quote, source, team, events, asked_by, asked_at)
               VALUES (?::uuid, ?, ?::uuid, ?, ?, ?, ?::jsonb, ?::uuid, ?)
               RETURNING ${QUOTE_COLUMNS}`,
              [
                tid(em),
                id,
                guardianUuid,
                quote,
                source,
                team,
                JSON.stringify([{ event: "asked", at: now.toISOString() }]),
                userUuid(a),
                now,
              ],
            );
            return r!;
          });
          await sendIntents(
            (r, o) => notifications.emitIntents(r, o),
            [
              notificationIntent("documents", "quote_permission_asked", {
                dedupeKey: `documents.quote_permission_asked:${id}:${guardianId}`,
                recipientUserId: guardianId,
                title: "May we quote you?",
                body: "The academy asks to share your feedback on its website. Open the app to choose how you are named, or say no.",
                createdAt: now.toISOString(),
                data: { askId: id },
              }),
            ],
            "marketing.site-asks",
          );
          await recordAudit(a, a.tenantID, {
            action: "site.quote_asked",
            scopePath: rootOf(a),
            target: { type: "site", id, label: "Website quote" },
            idempotencyKey: req.idempotencyKey,
          });
          return editorView(row);
        },
      );
    }),
);

async function myRow(em: EntityManager, a: Caller, id: string): Promise<QuoteRow> {
  if (!ASK_ID.test(id)) throw coded.notFound("marketing_quote_ask_not_found", "not found");
  const [r] = await em.execute<QuoteRow[]>(
    `SELECT ${QUOTE_COLUMNS} FROM site_quote_asks
      WHERE tenant_id = ?::uuid AND id = ? AND guardian_id = ?::uuid`,
    [tid(em), id, userUuid(a)],
  );
  // Another guardian's ask answers like an unknown one.
  if (!r) throw coded.notFound("marketing_quote_ask_not_found", "not found");
  return r;
}

async function myView(a: Caller, r: QuoteRow, host?: string | null): Promise<MyQuoteAskWire> {
  const names = await guardianNames(a.userID);
  const site =
    host !== undefined
      ? host
      : ((await tenancy.academySiteHosts({ tenantId: a.tenantID }).catch(() => null))?.primary ??
        null);
  return {
    id: r.id,
    quote: r.quote,
    source: r.source,
    status: r.status,
    nameAs: r.name_as,
    names: { ...names, team: r.team },
    askedAt: iso(r.asked_at)!,
    answeredAt: iso(r.answered_at),
    withdrawnAt: iso(r.withdrawn_at),
    since: r.status === "yes" ? iso(r.permission_at) : null,
    history: Array.isArray(r.events) ? r.events : [],
    host: site,
  };
}

/** `GET /marketing/me/quote-asks` — the caller's own asks in this academy, newest first. */
export const myQuoteAsks = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/me/quote-asks" },
  async (): Promise<{ asks: MyQuoteAskWire[] }> =>
    guard(async () => {
      const a = me();
      const rows = await inTenant(a, (em) =>
        em.execute<QuoteRow[]>(
          `SELECT ${QUOTE_COLUMNS} FROM site_quote_asks
            WHERE tenant_id = ?::uuid AND guardian_id = ?::uuid ORDER BY asked_at DESC LIMIT 50`,
          [tid(em), userUuid(a)],
        ),
      );
      if (!rows.length) return { asks: [] };
      const host =
        (await tenancy.academySiteHosts({ tenantId: a.tenantID }).catch(() => null))?.primary ??
        null;
      const asks: MyQuoteAskWire[] = [];
      for (const r of rows) asks.push(await myView(a, r, host));
      return { asks };
    }),
);

/** `GET /marketing/me/quote-asks/:id` — one of the caller's own asks. */
export const myQuoteAsk = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/me/quote-asks/:id",
  },
  async ({ id }: { id: string }): Promise<MyQuoteAskWire> =>
    guard(async () => {
      const a = me();
      const r = await inTenant(a, (em) => myRow(em, a, id));
      return myView(a, r);
    }),
);

async function tellAsker(r: QuoteRow, answer: "yes" | "no" | "withdrawn", at: string) {
  const intents: NotificationIntent[] = staffIntents({
    kind: "website_quote_answered",
    recordId: `${r.id}:${answer}:${at}`,
    data: { askId: r.id, answer },
    recipientUserIds: [toPublicId("user", r.asked_by)],
    at,
  });
  await sendIntents((x, o) => notifications.emitIntents(x, o), intents, "marketing.site-asks");
}

const changedMeanwhile = () =>
  coded.failedPrecondition(
    "marketing_quote_ask_already_answered",
    "This changed a moment ago. Reload and look again.",
  );

/**
 * `POST /marketing/me/quote-asks/:id/answer` — the guardian's yes (with how to be named) or no.
 * A yes may follow a no or a withdrawal (they changed their mind) and may change the name; a no
 * only answers an open ask (taking a yes back is `withdraw`). The first yes is the permission's
 * date and stays it, unless the name changes: a different way of being named is a new permission
 * (its instant is this answer), so a quote placed with the old one stops showing until the editor
 * copies the new attribution and permission onto it.
 */
export const answerQuoteAsk = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/me/quote-asks/:id/answer",
  },
  async (
    req: Idem & { id: string; answer: "yes" | "no"; nameAs?: QuoteNameAs },
  ): Promise<MyQuoteAskWire> =>
    guard(async () => {
      const a = personal();
      if (req.answer !== "yes" && req.answer !== "no")
        throw coded.invalidArgument("marketing_site_ask_invalid", "answer yes or no");
      if (req.answer === "yes" && !NAME_AS.includes(req.nameAs as QuoteNameAs))
        throw coded.invalidArgument(
          "marketing_site_ask_invalid",
          "choose how you would like to be named",
        );
      await hit(sendLimits, ANSWER_RULE, `${a.tenantID}:${a.userID}`);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `answerQuoteAsk:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const at = new Date().toISOString();
          const { before, after } = await inTenant(a, async (em) => {
            const cur = await myRow(em, a, req.id);
            const allowed =
              req.answer === "no"
                ? cur.status === "asked"
                : cur.status !== "yes" || cur.name_as !== req.nameAs;
            if (!allowed)
              throw coded.failedPrecondition(
                "marketing_quote_ask_already_answered",
                req.answer === "no"
                  ? "You already answered. Turn it off in Settings to take a yes back."
                  : "You already said yes this way",
              );
            const event: QuoteAskEvent =
              req.answer === "yes"
                ? { event: "yes", at, nameAs: req.nameAs as QuoteNameAs }
                : { event: "no", at };
            const [r] = await em.execute<QuoteRow[]>(
              `UPDATE site_quote_asks
                  SET status = ?, name_as = CASE WHEN ? = 'yes' THEN ? ELSE name_as END,
                      permission_at = CASE WHEN ? <> 'yes' THEN permission_at
                                           WHEN name_as IS DISTINCT FROM ? THEN ?::timestamptz
                                           ELSE coalesce(permission_at, ?::timestamptz) END,
                      answered_at = ?::timestamptz, withdrawn_at = NULL,
                      events = (events || ?::jsonb)
                WHERE tenant_id = ?::uuid AND id = ? AND guardian_id = ?::uuid AND status = ?
                RETURNING ${QUOTE_COLUMNS}`,
              [
                req.answer,
                req.answer,
                req.answer === "yes" ? req.nameAs : null,
                req.answer,
                req.answer === "yes" ? req.nameAs : null,
                at,
                at,
                at,
                JSON.stringify([event]),
                tid(em),
                req.id,
                userUuid(a),
                cur.status,
              ],
            );
            // Changed since it was read (a withdrawal in flight): nothing is overwritten.
            if (!r) throw changedMeanwhile();
            return { before: cur, after: r };
          });
          await recordAudit(a, a.tenantID, {
            action: "site.quote_answered",
            scopePath: rootOf(a),
            target: { type: "site", id: req.id, label: "Website quote" },
            changes: [
              { field: "status", before: before.status, after: after.status, class: "public" },
              { field: "nameAs", before: before.name_as, after: after.name_as, class: "public" },
            ].filter((c) => c.before !== c.after),
            idempotencyKey: req.idempotencyKey,
          });
          await tellAsker(after, req.answer, at);
          // A yes after a withdrawal brings an already placed quote back; a yes with another name is a
          // new permission, so the quote placed with the old one goes at once.
          if (after.status === "yes" && (before.status === "withdrawn" || before.status === "yes"))
            await purgeSiteCache(a.tenantID);
          return myView(a, after);
        },
      );
    }),
);

/**
 * `POST /marketing/me/quote-asks/:id/withdraw` — take a yes back: the quote leaves what visitors
 * get at once (the next read of the live site drops it, the cache is purged now), and the member
 * who asked is told; nobody is asked why.
 */
export const withdrawQuoteAsk = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/me/quote-asks/:id/withdraw",
  },
  async (req: Idem & { id: string }): Promise<MyQuoteAskWire> =>
    guard(async () => {
      const a = personal();
      await hit(sendLimits, ANSWER_RULE, `${a.tenantID}:${a.userID}`);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `withdrawQuoteAsk:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const at = new Date().toISOString();
          const after = await inTenant(a, async (em) => {
            const cur = await myRow(em, a, req.id);
            if (cur.status !== "yes")
              throw coded.failedPrecondition(
                "marketing_quote_ask_not_shown",
                "There is no yes to take back",
              );
            const [r] = await em.execute<QuoteRow[]>(
              `UPDATE site_quote_asks
                  SET status = 'withdrawn', withdrawn_at = ?::timestamptz,
                      events = (events || ?::jsonb)
                WHERE tenant_id = ?::uuid AND id = ? AND guardian_id = ?::uuid AND status = 'yes'
                RETURNING ${QUOTE_COLUMNS}`,
              [at, JSON.stringify([{ event: "withdrawn", at }]), tid(em), req.id, userUuid(a)],
            );
            if (!r) throw changedMeanwhile();
            return r;
          });
          await recordAudit(a, a.tenantID, {
            action: "site.quote_withdrawn",
            scopePath: rootOf(a),
            target: { type: "site", id: req.id, label: "Website quote" },
            changes: [{ field: "status", before: "yes", after: "withdrawn", class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          await purgeSiteCache(a.tenantID);
          await tellAsker(after, "withdrawn", at);
          return myView(a, after);
        },
      );
    }),
);

// ───────────────────────────── the live site: a withdrawn yes is gone ─────────────────────────

interface QuoteLike {
  permission?: { recordedBy?: unknown; recordedAt?: unknown } | null;
}
interface SectionLike {
  kind?: unknown;
  items?: unknown;
}
interface DocLike {
  pages?: { sections?: SectionLike[] }[];
}

const permissionKey = (p: { recordedBy?: unknown; recordedAt?: unknown }) => {
  const at = typeof p.recordedAt === "string" ? Date.parse(p.recordedAt) : Number.NaN;
  return typeof p.recordedBy === "string" && Number.isFinite(at)
    ? `${p.recordedBy}|${new Date(at).toISOString()}`
    : null;
};

/**
 * Drop the quotes whose guardian took their yes back (or turned the ask down after all), and a
 * quotes section left with none, from a stored document before it is projected for visitors
 * (pure; exported for tests). `revoked` holds `usr_…|<first yes ISO>` keys. Quotes whose
 * permission the editor recorded themselves (not from an ask) are kept as they are.
 */
export function withoutRevokedQuotes<T>(doc: T, revoked: ReadonlySet<string>): T {
  const d = doc as DocLike;
  if (!revoked.size || !d || !Array.isArray(d.pages)) return doc;
  let changed = false;
  const pages = d.pages.map((p) => {
    if (!Array.isArray(p?.sections)) return p;
    const sections = p.sections.flatMap((s) => {
      if (s?.kind !== "quotes" || !Array.isArray(s.items)) return [s];
      const items = (s.items as QuoteLike[]).filter((it) => {
        const k = it?.permission ? permissionKey(it.permission) : null;
        return !(k && revoked.has(k));
      });
      if (items.length === s.items.length) return [s];
      changed = true;
      return items.length ? [{ ...s, items }] : [];
    });
    return changed ? { ...p, sections } : p;
  });
  return changed ? ({ ...d, pages } as T) : doc;
}

/** The quotes a document carries that came from an ask (their permission keys). */
function askedKeys(doc: unknown): { by: string[]; keys: Set<string> } {
  const d = doc as DocLike;
  const keys = new Set<string>();
  for (const p of Array.isArray(d?.pages) ? d.pages : [])
    for (const s of Array.isArray(p?.sections) ? p.sections : [])
      if (s?.kind === "quotes" && Array.isArray(s.items))
        for (const it of s.items as QuoteLike[]) {
          const k = it?.permission ? permissionKey(it.permission) : null;
          if (k) keys.add(k);
        }
  return { by: [...new Set([...keys].map((k) => k.split("|")[0]!))], keys };
}

/**
 * The permission keys that no longer stand (pure). A key naming a guardian who has asks in this
 * academy stands only while one of that guardian's asks is at `yes` with that first-yes instant: a
 * withdrawn or refused ask, a yes whose name changed since (a new instant), and a permission an
 * editor wrote onto a guardian's words with a time of their own all fail it. A key naming someone
 * with no ask here is the editor's own recorded permission and stands.
 */
function staleKeys(
  keys: ReadonlySet<string>,
  rows: readonly { guardian_id: string; permission_at: Date | null; status: string }[],
): Set<string> {
  const askers = new Set(rows.map((r) => toPublicId("user", r.guardian_id)));
  const standing = new Set(
    rows
      .filter((r) => r.status === "yes" && r.permission_at)
      .map((r) => `${toPublicId("user", r.guardian_id)}|${iso(r.permission_at)}`),
  );
  return new Set([...keys].filter((k) => askers.has(k.split("|")[0]!) && !standing.has(k)));
}

/**
 * The live document without the quotes whose permission was taken back, read inside the academy
 * the host resolved to (`em` is in that tenant). One small read, only when the document carries a
 * quote with a recorded permission.
 */
export async function dropWithdrawnQuotes<T>(em: EntityManager, doc: T): Promise<T> {
  const { by, keys } = askedKeys(doc);
  const uuids = by.flatMap((u) => tryFromPublicId("user", u) ?? []);
  if (!uuids.length) return doc;
  try {
    const rows = await em.execute<
      { guardian_id: string; permission_at: Date | null; status: string }[]
    >(
      `SELECT guardian_id::text AS guardian_id, permission_at, status FROM site_quote_asks
        WHERE tenant_id = ?::uuid AND guardian_id = ANY(?::uuid[])`,
      [tid(em), `{${uuids.join(",")}}`],
    );
    return withoutRevokedQuotes(doc, staleKeys(keys, rows));
  } catch (e) {
    // Any doubt hides every asked quote: a quote is never shown without a standing yes.
    warn("site asks: quote permissions unreadable", {
      code: (e as { code?: string }).code ?? "unknown",
    });
    return withoutRevokedQuotes(doc, keys);
  }
}

// ───────────────────────────── publish: a quote needs its real yes for those exact words ─────

/**
 * A quote whose recorded permission came from an ask (the permission names the guardian and the
 * first-yes instant of a real ask) goes live only while that ask stands at `yes` AND the quote still
 * says the words the guardian approved: the published words are compared with the ask's (a hash of
 * each, trimmed), in at least one language (the others are translations). A permission the editor
 * recorded themselves, naming someone with no ask here, is the editor's own call and is left as it
 * is; a permission naming a guardian who has asks here must be the instant of one of their yes asks
 * (a name change makes a new one), else it is refused as not their current agreement. Refuses with
 * `marketing_site_quote_not_approved`, the message naming the quote.
 */
export async function requireQuotesApproved(doc: unknown, em: EntityManager): Promise<void> {
  const d = doc as DocLike;
  const wanted: { where: string; by: string; key: string; texts: string[] }[] = [];
  for (const [pi, p] of (Array.isArray(d?.pages) ? d.pages : []).entries())
    for (const [si, sec] of (Array.isArray(p?.sections) ? p.sections : []).entries())
      if (sec?.kind === "quotes" && Array.isArray(sec.items))
        for (const [ii, it] of (
          sec.items as (QuoteLike & { quote?: Record<string, unknown> })[]
        ).entries()) {
          const k = it?.permission ? permissionKey(it.permission) : null;
          if (!k) continue;
          wanted.push({
            where: `pages[${pi}].sections[${si}].items[${ii}]`,
            by: k.split("|")[0]!,
            key: k,
            texts: Object.values(it.quote ?? {}).filter((t): t is string => typeof t === "string"),
          });
        }
  if (!wanted.length) return;
  const uuids = wanted.flatMap((w) => tryFromPublicId("user", w.by) ?? []);
  const rows = uuids.length
    ? await em.execute<
        { guardian_id: string; permission_at: Date | null; status: string; quote: string }[]
      >(
        `SELECT guardian_id::text AS guardian_id, permission_at, status, quote FROM site_quote_asks
          WHERE tenant_id = ?::uuid AND guardian_id = ANY(?::uuid[])`,
        [tid(em), `{${[...new Set(uuids)].join(",")}}`],
      )
    : [];
  const asks = new Map(
    rows
      .filter((r) => r.permission_at)
      .map((r) => [`${toPublicId("user", r.guardian_id)}|${iso(r.permission_at)}`, r]),
  );
  const askers = new Set(rows.map((r) => toPublicId("user", r.guardian_id)));
  const hash = (t: string) =>
    createHash("sha256").update(t.replace(/\s+/g, " ").trim()).digest("hex");
  for (const w of wanted) {
    const ask = asks.get(w.key);
    if (!ask) {
      if (!askers.has(w.by)) continue; // the editor's own recorded permission: not from an ask
      throw coded.failedPrecondition(
        "marketing_site_quote_not_approved",
        `${w.where}: the permission is not the guardian's current agreement: ask again or copy the new attribution`,
      );
    }
    if (ask.status !== "yes" || !w.texts.some((t) => hash(t) === hash(ask.quote)))
      throw coded.failedPrecondition(
        "marketing_site_quote_not_approved",
        `${w.where}: this quote is not the words the guardian agreed to, or the agreement was taken back`,
      );
  }
}

/**
 * A stored document with an erased guardian's words taken out (pure; exported for tests): every quote
 * whose permission names `userId` keeps its stub (the permission, so the live filter still hides it)
 * and loses its words and role. With `asks` (the permission keys of the erased member's OWN asks,
 * `permissionKey`) only a permission that matches one of them counts: an editor who recorded a
 * permission for someone else's words is not that family, so their erasure leaves those words alone.
 * Answers the same object when nothing changed.
 */
export function withoutGuardianWords<T>(
  doc: T,
  userId: string,
  erased: string,
  asks?: ReadonlySet<string>,
): T {
  const d = doc as DocLike;
  if (!d || !Array.isArray(d.pages)) return doc;
  let changed = false;
  const blank = (t: unknown) =>
    t && typeof t === "object"
      ? Object.fromEntries(Object.entries(t as Record<string, unknown>).map(([l]) => [l, erased]))
      : t;
  const pages = d.pages.map((p) => {
    if (!Array.isArray(p?.sections)) return p;
    const sections = p.sections.map((s) => {
      if (s?.kind !== "quotes" || !Array.isArray(s.items)) return s;
      const items = (s.items as (QuoteLike & { quote?: unknown; role?: unknown })[]).map((it) => {
        if (it?.permission?.recordedBy !== userId) return it;
        const key = permissionKey(it.permission);
        if (asks && (!key || !asks.has(key))) return it;
        changed = true;
        return { ...it, quote: blank(it.quote), role: blank(it.role) };
      });
      return { ...s, items };
    });
    return { ...p, sections };
  });
  return changed ? ({ ...d, pages } as T) : doc;
}
