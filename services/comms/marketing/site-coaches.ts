import { createHmac } from "node:crypto";

import { warn } from "encore.dev/log";
import { iam, settings, tenancy } from "~encore/clients";

import { holdsStaffRole } from "../../lib/staff-role";
import { authAs } from "../../lib/synthetic-auth";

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
 * The public item carries the editor's words, the sport keys of the teams the coach runs and an
 * official photo (null until staff photos merge: `approvedPhoto` below). Never a user id, staff
 * id, email or title from the record. Tenant from the caller's context (the host's academy).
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

/** The person still holds a staff role in the academy (iam now); no on any doubt. */
async function stillStaff(tenantId: string, userId: string): Promise<boolean> {
  try {
    const { grants } = await iam.resolve({ userID: userId, tenantID: tenantId });
    return holdsStaffRole(grants);
  } catch (e) {
    warn("site coaches: role unreadable", { code: (e as { code?: string }).code ?? "unknown" });
    return false;
  }
}

/**
 * The coach's APPROVED staff official photo as a site image, or null (the site then draws the
 * staff default character). Returns null for every coach until feat/staff-photo-2026-11-14 is
 * merged: this branch has no staff-photo store.
 *
 * Replaced, once that branch is merged, by tenancy's staff-photos.ts (`staff_official_photos`):
 * the approved photo is the row with `approved_file_id IS NOT NULL AND left_at IS NULL` joined to
 * an active `structure_staff` record, exactly the WHERE clause of `staffPhotoLinks`
 * (`GET /tenancy/staff/photos/links`). That endpoint needs a member's AuthData and signs a
 * 5-minute link per user, so the wiring step adds its no-caller twin beside it,
 * `tenancy.siteStaffPhotos({ tenantId, staffIds })` → `{ photos: { staffId, width, height }[] }`
 * (the 1024 px EXIF-free variant's size), and this function returns
 * `{ key: "stf_" + <opaque per-site id>, width, height }`; marketing's site-images.ts then
 * resolves an `stf_…` key on `GET /sites/image` to a signed URL of that variant, re-checking the
 * same clause (and this file's yes) on every request.
 */
export async function approvedPhoto(
  _tenantId: string,
  _staffRef: string,
): Promise<CoachLiveItem["photo"]> {
  return null;
}

/**
 * The live items of a `coaches` section: only the chosen refs, only coaches who said yes, in the
 * academy's order. `salt` is the published version's data salt (site-v2.ts `publicKey`), so a
 * coach's key matches every other live key of the site; without it the key is derived from the
 * tenant (still never the staff id).
 */
export async function coachesLive(
  tenantId: string,
  refs: readonly CoachChoice[],
  salt?: string,
): Promise<CoachLiveItem[]> {
  const seen = new Set<string>();
  const chosen = refs
    .filter((c) => isStaffRef(c.ref) && !seen.has(c.ref) && !!seen.add(c.ref))
    .slice(0, MAX_COACHES);
  if (!chosen.length) return [];
  const { staff } = await tenancy.siteStaff({ tenantId, refs: chosen.map((c) => c.ref) });
  const facts = new Map(staff.map((s) => [s.ref, s]));
  const shown = await Promise.all(
    chosen.map(async (c) => {
      const f = facts.get(c.ref);
      if (!f) return null;
      const [yes, staffRole] = await Promise.all([
        showsMe(tenantId, f.userId),
        stillStaff(tenantId, f.userId),
      ]);
      if (!yes || !staffRole) return null;
      const item: CoachLiveItem = {
        key: keyOf(salt ?? tenantId, c.ref),
        label: labelOr(c.label, f.firstName),
        description: c.description ?? null,
        sports: f.sports,
        photo: await approvedPhoto(tenantId, c.ref),
      };
      return item;
    }),
  );
  return shown.filter((x): x is CoachLiveItem => x !== null);
}
