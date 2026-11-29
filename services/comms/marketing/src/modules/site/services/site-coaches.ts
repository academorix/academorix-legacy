import { createHmac } from "node:crypto";

import {
  STAFF_DECLARATION_REQUIRED_CODE,
  publicSiteView,
  staffDeclarationProblem,
  type SiteCoachesSection,
  type SiteDocumentV2,
  type SiteTrialsSection,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { iam, scheduling, settings, tenancy } from "~encore/clients";

import { coded } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { getOrm } from "../../../database/orm";
import { liveTeamSwitches, storedSwitches } from "./site-team-switches";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * Coaches on an academy website (sites revamp, content contract §4): the live items of a
 * `coaches` section. The editor chose staff members (`stf_…` refs) and typed what the public sees
 * (label: by default the first name; description: the role line); this file decides who of them
 * appears now, in the academy's order:
 *
 *   - an active staff record with an account (tenancy `siteStaff`; a leaver is gone),
 *   - who still holds a staff role in the academy (iam: a revoked role is gone at once),
 *   - and whose OWN answer "Show me on the academy website" is yes (the per-academy user setting
 *     `marketing.website.showMe`, default no, read as that person; its history is who + when).
 *     Any doubt (settings or iam unreachable) answers no: a coach is never shown without a yes.
 *
 * Families and athletes never appear: only `stf_…` refs are read, and only staff records answer.
 * The public item carries the editor's words, the sport keys of the teams the coach runs and the
 * coach's APPROVED official photo as an `stf_…` key (`coachPhotoKey`; null without one, and the
 * site draws the staff default character). Never a user id, staff id, file id, email or title from
 * the record. Tenant from the caller's context (the host's academy).
 *
 * The academy's staff declaration (./site-staff-declaration.ts: only staff aged 18 or over appear)
 * comes first: while the academy has no confirmation row, `coachesLive` answers nobody, so every
 * public path that shows a coach (a coaches section, a trial's coach, a team card, a news author,
 * a coach photo link) draws its empty state; and a publish that would show staff is refused
 * (`requireStaffDeclared`). Staff date of birth is not held, so this is the age control.
 *
 * The site's cache (`siteDataCache`, ≤ 120 s) is dropped at once when a coach changes their
 * answer, leaves, or loses their staff role (./site-coach-cache.ts), so a withdrawal shows on the
 * next render.
 */

/** The coach's own answer (declared in ./settings-definitions.ts). */
export const SHOW_ME_KEY = "marketing.website.showMe";

/** Coaches read per section (a coaches section holds far fewer). */
export const MAX_COACHES = 50;

export interface CoachLiveItem {
  key: string;
  label: Record<string, string>;
  description: Record<string, string> | null;
  sports: string[];
  photo: { key: string; width: number; height: number } | null;
}

export interface CoachChoice {
  ref: string;
  label: Record<string, string>;
  description?: Record<string, string>;
}

/**
 * The public key of a chosen record; the same formula as site-v2.ts's `publicKey` (kept here so
 * this file has no load-time dependency on site-v2.ts, which imports it).
 */
const keyOf = (salt: string, ref: string): string =>
  createHmac("sha256", salt).update(ref).digest("base64url").slice(0, 12);

const isStaffRef = (ref: string) => /^stf_[A-Za-z0-9]{6,40}$/.test(ref);

/** The editor's label, or the first name in each language the label left empty (pure). */
export function labelOr(label: Record<string, string>, firstName: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(label ?? {})) out[k] = v?.trim() ? v : firstName;
  if (!Object.values(out).some((v) => v.trim())) out.en = firstName;
  return out;
}

/** The person's own "Show me on the academy website" answer here; no on any doubt. */
export async function showsMe(tenantId: string, userId: string): Promise<boolean> {
  try {
    const set = await settings.effectiveInternal(
      { scope: "user" },
      { authData: authAs({ tenantID: tenantId, userID: userId, name: "Website" }) },
    );
    return set.entries.find((e) => e.key === SHOW_ME_KEY)?.value === true;
  } catch (e) {
    warn("site coaches: answer unreadable", { code: (e as { code?: string }).code ?? "unknown" });
    return false;
  }
}

/** Whether the academy (the transaction's tenant) has confirmed the staff declaration. */
export async function staffDeclaredIn(em: EntityManager): Promise<boolean> {
  const rows = await em.execute<{ one: number }[]>(
    `SELECT 1 AS one FROM site_staff_declarations WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return rows.length > 0;
}

/** Whether this academy has confirmed the staff declaration (the public read; tenant from the host). */
export async function staffDeclared(tenantId: string): Promise<boolean> {
  return withTenant(await getOrm(), { tenantID: tenantId }, (em) => staffDeclaredIn(em));
}

/**
 * One read of the declaration for a batch of `coachesLive` calls (one public data request makes
 * several, in parallel: trial coaches, team coaches, every coaches section). The read happens on
 * the first ask, once, and every ask in the batch shares it. Scope it to ONE request: never keep it
 * in a module variable (the gate must be read fresh by every request; nothing is cached across them).
 */
export function staffDeclaredOnce(tenantId: string): () => Promise<boolean> {
  let read: Promise<boolean> | undefined;
  return () => (read ??= staffDeclared(tenantId));
}

/**
 * Publish gate: a document with a visible Coaches section that lists staff goes live only after the
 * academy confirmed the declaration. Refuses with `marketing_staff_declaration_required`, the
 * message naming the section (`pages[i].sections[j]: ...`) so the console can open it.
 */
export async function requireStaffDeclared(doc: SiteDocumentV2, em: EntityManager): Promise<void> {
  const problem = staffDeclarationProblem(doc, await staffDeclaredIn(em));
  if (problem) throw coded.failedPrecondition(STAFF_DECLARATION_REQUIRED_CODE, problem);
}

/**
 * Which of these people still hold a staff role in the academy NOW (iam's `activeStaff`: the grant
 * started, is not expired or revoked, and a custom role still resolves to a permission); no on any
 * doubt. AuthData cannot answer it (grants carry their dates unapplied, a custom role arrives
 * expanded), so a coach whose grant ran out would stay on the public page.
 */
async function activeStaffOf(tenantId: string, userIds: readonly string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  try {
    const { userIds: staff } = await iam.activeStaff(
      { userIds: [...userIds] },
      { authData: authAs({ tenantID: tenantId, name: "Website coaches" }) },
    );
    return new Set(staff);
  } catch (e) {
    warn("site coaches: staff roles unreadable", {
      code: (e as { code?: string }).code ?? "unknown",
    });
    return new Set();
  }
}

/** The derived copy's bound (tenancy site-staff-photos.ts): photos are drawn in a square frame. */
export const COACH_PHOTO_SIZE = { width: 1024, height: 1024 } as const;

/**
 * A coach photo's public key: `stf_` + the coach's own public key (opaque per published version,
 * never the staff id). `GET /sites/image` resolves it back with `coachPhotoUrl` below.
 */
export const coachPhotoKey = (salt: string, ref: string): string => `stf_${keyOf(salt, ref)}`;

/**
 * Which of these staff records have an APPROVED official photo now (tenancy `siteStaffPhotos`:
 * approved, the person still holds a staff role here, an active record; the same clause as
 * `GET /tenancy/staff/photos/links`). Unreadable = none: the site then draws the staff default
 * character, never a broken picture.
 */
async function approvedPhotos(tenantId: string, refs: readonly string[]): Promise<Set<string>> {
  if (!refs.length) return new Set();
  try {
    const { staffIds } = await tenancy.siteStaffPhotos({ tenantId, staffIds: [...refs] });
    return new Set(staffIds);
  } catch (e) {
    warn("site coaches: photos unreadable", { code: (e as { code?: string }).code ?? "unknown" });
    return new Set();
  }
}

/**
 * The live items of a `coaches` section: only the chosen refs, only coaches who said yes, in the
 * academy's order. `salt` is the published version's data salt (site-v2.ts `publicKey`), so a
 * coach's key matches every other live key of the site; without it the key is derived from the
 * tenant (still never the staff id). The staff declaration is a server-side gate read through
 * `declared` (RLS, the tenant's own row): one read per request when the caller passes the same
 * `staffDeclaredOnce(tenantId)` to every call of its batch.
 */
export async function coachesLive(
  tenantId: string,
  refs: readonly CoachChoice[],
  salt?: string,
  /** The batch's shared declaration read (`staffDeclaredOnce`); alone, the call reads it itself. */
  declared: () => Promise<boolean> = () => staffDeclared(tenantId),
): Promise<CoachLiveItem[]> {
  const seen = new Set<string>();
  const chosen = refs
    .filter((c) => isStaffRef(c.ref) && !seen.has(c.ref) && !!seen.add(c.ref))
    .slice(0, MAX_COACHES);
  if (!chosen.length) return [];
  // No confirmation that only adult staff appear: nobody appears, however the coach answered.
  if (!(await declared())) return [];
  const { staff } = await tenancy.siteStaff({ tenantId, refs: chosen.map((c) => c.ref) });
  const facts = new Map(staff.map((s) => [s.ref, s]));
  const photos = await approvedPhotos(
    tenantId,
    staff.map((s) => s.ref),
  );
  const active = await activeStaffOf(
    tenantId,
    staff.map((s) => s.userId),
  );
  const shown = await Promise.all(
    chosen.map(async (c) => {
      const f = facts.get(c.ref);
      if (!f) return null;
      const yes = await showsMe(tenantId, f.userId);
      if (!yes || !active.has(f.userId)) return null;
      // The photo only with the coach's own yes (checked above) and an approved photo now.
      const item: CoachLiveItem = {
        key: keyOf(salt ?? tenantId, c.ref),
        label: labelOr(c.label, f.firstName),
        description: c.description ?? null,
        sports: f.sports,
        photo: photos.has(c.ref)
          ? { key: coachPhotoKey(salt ?? tenantId, c.ref), ...COACH_PHOTO_SIZE }
          : null,
      };
      return item;
    }),
  );
  return shown.filter((x): x is CoachLiveItem => x !== null);
}

/**
 * The lead coaches of the trial sessions a visitor can see (the trials sections of the public
 * view), as choices: the coaches section's words for them when one chose them, else none (their
 * first name then). The booked page's "Your coach" (canvas SiteTrialInstant) shows them, under the
 * same rule as a coaches section: their own yes and an approved photo (`coachesLive`).
 */
export async function trialCoachChoices(
  tenantId: string,
  doc: SiteDocumentV2,
  trialRefs: readonly string[],
): Promise<Map<string, CoachChoice>> {
  const out = new Map<string, CoachChoice>();
  if (!trialRefs.length) return out;
  const { trials } = await scheduling.siteTrialTeams({ tenantId, refs: [...trialRefs] });
  const words = new Map(
    doc.pages
      .flatMap((p) => p.sections)
      .filter((s): s is SiteCoachesSection => s.kind === "coaches" && Array.isArray(s.items))
      .flatMap((s) => s.items)
      .map((c) => [c.ref, c] as const),
  );
  for (const t of trials) {
    if (!t.coachRef || !isStaffRef(t.coachRef)) continue;
    const w = words.get(t.coachRef);
    out.set(t.ref, {
      ref: t.coachRef,
      label: w?.label ?? {},
      ...(w?.description ? { description: w.description } : {}),
    });
  }
  return out;
}

/**
 * The coach of a team shown on its card whose photo key this is (board TeamWebsiteSwitches): the
 * team is chosen in a Programmes section a visitor can see, is on the site, and its coach switch is
 * on. `coachesLive` still decides the rest (their own yes, an approved photo).
 */
async function teamCoachChoice(
  tenantId: string,
  doc: SiteDocumentV2,
  salt: string,
  key: string,
): Promise<CoachChoice | undefined> {
  const shown = new Set(
    publicSiteView(doc).pages.flatMap((p) =>
      p.sections.filter((s) => s.kind === "programmes").map((s) => s.id),
    ),
  );
  const refs = doc.pages
    .flatMap((p) => p.sections)
    .filter((s) => s.kind === "programmes" && shown.has(s.id))
    .flatMap((s) => ((s as { items?: { ref: string }[] }).items ?? []).map((c) => c.ref));
  if (!refs.length) return undefined;
  const switches = await liveTeamSwitches(tenantId);
  const on = [...new Set(refs)].filter((r) => {
    const w = storedSwitches(switches, r);
    return w.onSite && w.showCoach;
  });
  if (!on.length) return undefined;
  const { coaches } = await tenancy.teamCoaches({ tenantId, teamRefs: on.slice(0, 50) });
  const hit = coaches.find((c) => isStaffRef(c.staffId) && coachPhotoKey(salt, c.staffId) === key);
  return hit ? { ref: hit.staffId, label: {} } : undefined;
}

/** The trial coach whose photo key this is, among the trials a visitor can see, or undefined. */
async function trialCoachChoice(
  tenantId: string,
  doc: SiteDocumentV2,
  salt: string,
  key: string,
): Promise<CoachChoice | undefined> {
  const shown = new Set(
    publicSiteView(doc).pages.flatMap((p) =>
      p.sections.filter((s) => s.kind === "trials").map((s) => s.id),
    ),
  );
  const refs = doc.pages
    .flatMap((p) => p.sections)
    .filter((s): s is SiteTrialsSection => s.kind === "trials" && shown.has(s.id))
    .flatMap((s) => (Array.isArray(s.items) ? s.items.map((c) => c.ref) : []));
  if (!refs.length) return undefined;
  const coaches = await trialCoachChoices(tenantId, doc, [...new Set(refs)].slice(0, 50));
  return [...coaches.values()].find((c) => coachPhotoKey(salt, c.ref) === key);
}

/**
 * The signed link behind a coach photo key (`GET /sites/image`, marketing site-images.ts), or
 * null. Re-decided on every request from the live published document: the key must be the photo
 * key of a coach chosen in a coaches section a visitor can see (`publicSiteView` keeps it), that
 * coach must still be shown (`coachesLive`: an active staff record, a staff role, their own yes)
 * and still have an approved photo; then tenancy signs the 256 px copy (1024 px for a width of
 * 960 or more). `salt` is the published version's data salt, as for `/sites/data`.
 */
export async function coachPhotoUrl(o: {
  tenantId: string;
  doc: SiteDocumentV2;
  salt: string;
  key: string;
  width: number;
}): Promise<string | null> {
  if (!/^stf_[A-Za-z0-9_-]{12}$/.test(o.key)) return null;
  const shown = new Set(
    publicSiteView(o.doc).pages.flatMap((p) =>
      p.sections.filter((s) => s.kind === "coaches").map((s) => s.id),
    ),
  );
  const choices = o.doc.pages
    .flatMap((p) => p.sections)
    .filter((s): s is SiteCoachesSection => s.kind === "coaches" && shown.has(s.id))
    .flatMap((s) => (Array.isArray(s.items) ? s.items : []));
  const choice =
    choices.find((c) => coachPhotoKey(o.salt, c.ref) === o.key) ??
    (await trialCoachChoice(o.tenantId, o.doc, o.salt, o.key)) ??
    (await teamCoachChoice(o.tenantId, o.doc, o.salt, o.key));
  if (!choice) return null;
  const [coach] = await coachesLive(o.tenantId, [choice], o.salt);
  if (!coach?.photo || coach.photo.key !== o.key) return null;
  const { url } = await tenancy.siteStaffPhotoUrl({
    tenantId: o.tenantId,
    staffId: choice.ref,
    size: o.width >= 960 ? "1024" : "256",
  });
  return url;
}
