import { CONSOLE_ROLE_KEYS, STAFF_MODE_ROLE_KEYS } from "@academorix/access";
import { fromPublicId } from "../../lib/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { people, tenancy } from "~encore/clients";

import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { db } from "./db";
import { activeMembershipsOf } from "./membership-store";
import { verifiedIdentitiesOf } from "./uae-pass-verification";

/*
 * `GET /identity/me` — the bootstrap payload the apps' `me()` maps to (`Me` in
 * @academorix/domain): the user, every active membership (with the academy's summary), the
 * active tenant, its personas, the caller's grants there, their athlete / staff record and the
 * console role. Everything comes from AuthData + the owners (tenancy summaries, people's
 * relationships, tenancy's staff directory) — nothing from the request.
 */

type DomainRole =
  | "owner"
  | "admin"
  | "branch_manager"
  | "head_coach"
  | "coach"
  | "parent_guardian"
  | "athlete"
  | "front_desk"
  | "finance"
  | "medical"
  | "viewer";

const DOMAIN_ROLES = new Set<string>([
  "owner",
  "admin",
  "branch_manager",
  "head_coach",
  "coach",
  "parent_guardian",
  "athlete",
  "front_desk",
  "finance",
  "medical",
  "viewer",
]);

/** iam role → the apps' domain role (`guardian` is `parent_guardian` there); iam-only roles drop. */
export function domainRole(role: string | null): DomainRole | null {
  if (!role) return null;
  const r = role === "guardian" ? "parent_guardian" : role;
  return DOMAIN_ROLES.has(r) ? (r as DomainRole) : null;
}

/**
 * Roles that open the console under another console role's name. A head coach is a coach with
 * cancel / reschedule rights on their teams: the console's coach workspace (team-scoped) is
 * theirs too — without this, staff who are only head coaches got no console at all.
 */
const CONSOLE_ROLE_ALIASES: Readonly<Record<string, (typeof CONSOLE_ROLE_KEYS)[number]>> = {
  head_coach: "coach",
};

/** The console role: the first console role (in console order) the caller holds anywhere. */
export function consoleRoleOf(roles: readonly (string | null)[]): DomainRole | null {
  const held = new Set(
    roles.filter((r): r is string => !!r).map((r) => CONSOLE_ROLE_ALIASES[r] ?? r),
  );
  const key = CONSOLE_ROLE_KEYS.find((k) => held.has(k));
  return key ? domainRole(key) : null;
}

/**
 * The mobile staff persona (spec 054 D1): held iff a grant in the active tenant carries a staff
 * mode role. Derived on every `me`, never written to `memberships.personas`, so revoking the role
 * removes it. `dsl` / `viewer` alone stay console-only (OD-10).
 */
export function staffPersona(grants: readonly { role: string | null }[]): boolean {
  const keys: readonly string[] = STAFF_MODE_ROLE_KEYS;
  return grants.some((g) => !!g.role && keys.includes(g.role));
}

export interface MeWire {
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    /** The verified phone (E.164) attached through the phone-code flow; null until then. */
    phone: string | null;
    /** What the member asked to be called (spec 057 V.35); null until set. */
    preferredName: string | null;
    avatarUrl: string | null;
    locale: "en" | "ar" | "ru";
    /** false until the address is verified; the app offers a soft, skippable prompt. */
    emailVerified: boolean;
    /**
     * UAE PASS (16.6): null until linked. `verified` = SOP2/3; the EN / AR names prefill empty
     * name fields and are never editable. The Emirates ID number is never returned.
     */
    verifiedIdentity: { verified: boolean; nameEn: string | null; nameAr: string | null } | null;
  };
  memberships: {
    tenant: { id: string; name: string; slug: string; logoUrl: string | null; brandColor: string };
    personas: string[];
  }[];
  /** null until the session has an active academy (switch-tenant). */
  activeTenantId: string | null;
  personas: string[];
  grants: { role: string; scopePath: string; expiresAt: string | null }[];
  athleteId: string | null;
  staffId: string | null;
  consoleRole: string | null;
  /** A platform operator suspended the active academy: the apps show the "Suspended" screen. */
  academySuspended: boolean;
}

export const me = api(
  { expose: true, auth: true, method: "GET", path: "/identity/me" },
  async (): Promise<MeWire> =>
    guard(async () => {
      const a = caller();
      const internalUserId = fromPublicId("user", a.userID);
      const user = await db.queryRow<{
        name: string;
        email: string;
        image: string | null;
        locale: string | null;
        emailVerified: boolean;
        phoneNumber: string | null;
        phoneNumberVerified: boolean | null;
        preferredName: string | null;
      }>`
        SELECT name, email, image, locale, "emailVerified", "phoneNumber", "phoneNumberVerified",
               "preferredName"
          FROM "user" WHERE id = ${internalUserId}`;
      const verified = await verifiedIdentitiesOf([internalUserId]);
      const [first, ...rest] = (user?.name ?? a.displayName).trim().split(/\s+/);
      const rows = await activeMembershipsOf(a.userID);
      const summaries = rows.length
        ? (await tenancy.tenantSummaries({ ids: rows.map((m) => m.tenantId) })).tenants
        : [];
      const byId = new Map(summaries.map((t) => [t.id, t]));
      const memberships = rows.flatMap((m) => {
        const t = byId.get(m.tenantId);
        return t
          ? [
              {
                tenant: {
                  id: t.id,
                  name: t.name,
                  slug: t.slug,
                  logoUrl: t.logoUrl,
                  brandColor: t.brandColor,
                },
                personas: [...m.personas],
              },
            ]
          : [];
      });
      const active = a.tenantID ? rows.find((m) => m.tenantId === a.tenantID) : undefined;
      let athleteId: string | null = null;
      let staffId: string | null = null;
      if (a.tenantID) {
        // Best effort: a service that can't answer leaves the field null, never fails sign-in.
        [athleteId, staffId] = await Promise.all([
          people
            .relationships()
            .then((r) => r.athleteId)
            .catch((e: unknown) => {
              warn("me: people.relationships unavailable", { error: String(e) });
              return null;
            }),
          tenancy
            .myStaff()
            .then((r) => r.staffId)
            .catch((e: unknown) => {
              warn("me: tenancy.myStaff unavailable", { error: String(e) });
              return null;
            }),
        ]);
      }
      const grants = a.grants.flatMap((g) => {
        const role = domainRole(g.role);
        return role ? [{ role, scopePath: g.scopePath, expiresAt: g.expiresAt }] : [];
      });
      return {
        user: {
          id: a.userID,
          firstName: first ?? "",
          lastName: rest.join(" "),
          email: user?.email ?? "",
          phone: user?.phoneNumberVerified ? user.phoneNumber : null,
          preferredName: user?.preferredName ?? null,
          avatarUrl: user?.image ?? null,
          locale: user?.locale === "ar" ? "ar" : user?.locale === "ru" ? "ru" : "en",
          emailVerified: user?.emailVerified ?? false,
          verifiedIdentity: verified.get(internalUserId) ?? null,
        },
        memberships,
        activeTenantId: active ? a.tenantID : null,
        personas: active
          ? [
              ...active.personas.filter((p) => p !== "staff"),
              ...(staffPersona(a.grants) ? ["staff"] : []),
            ]
          : [],
        grants,
        athleteId,
        staffId,
        consoleRole: consoleRoleOf(a.grants.map((g) => g.role)),
        academySuspended: a.tenantStatus === "suspended",
      };
    }),
);
