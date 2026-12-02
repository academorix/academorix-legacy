import { STAFF_MODE_ROLE_KEYS } from "@academorix/iam";
import { fromPublicId } from "@academorix/db";
import { avatarConfigWire, storedAvatar } from "@academorix/domain";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { people, tenancy } from "~encore/clients";

import { caller } from "#lib/authz";
import { guard } from "#lib/errors";
import {
  consoleRoleOf,
  domainRole,
  type DomainRole,
} from "../../console/functions/console-role.function";
import { db } from "../../../infra/database";
import { activeMembershipsOf } from "../services/membership-store.service";
import type { MemberAvatarWire } from "./profile.action";
import { verifiedIdentitiesOf } from "./uae-pass-verification.action";
import { callerName } from "./caller-names";

/*
 * `GET /identity/me` — the bootstrap payload the apps' `me()` maps to (`Me` in
 * @academorix/domain): the user, every active membership (with the academy's summary), the
 * active tenant, its personas, the caller's grants there, their athlete / staff record and the
 * console role. Everything comes from AuthData + the owners (tenancy summaries, people's
 * relationships, tenancy's staff directory) — nothing from the request.
 */

/**
 * The mobile staff persona (spec 054 D1): held iff a grant in the active tenant carries a staff
 * mode role. Derived on every `me`, never written to `memberships.personas`, so revoking the role
 * removes it. `dsl` / `viewer` alone stay console-only (OD-10).
 */
export function staffPersona(grants: readonly { role: string | null }[]): boolean {
  const keys: readonly string[] = STAFF_MODE_ROLE_KEYS;
  return grants.some((g) => !!g.role && keys.includes(g.role));
}

export { consoleRoleOf, domainRole };

/** The console role of the request: from the grants, or — while enrolment is due — the kept one. */
export function meConsoleRole(a: {
  grants: readonly { role: string | null }[];
  factorEnrolmentDue?: boolean;
  factorEnrolmentConsoleRole?: string | null;
}): DomainRole | null {
  if (a.factorEnrolmentDue) return domainRole(a.factorEnrolmentConsoleRole ?? null);
  return consoleRoleOf(a.grants.map((g) => g.role));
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
    /** The character avatar the member built (preset ids); null = the one picked from their id. */
    avatar: MemberAvatarWire | null;
    avatarUrl: string | null;
    locale: "en" | "ar" | "ru";
    /** false until the address is verified; the app offers a soft, skippable prompt. */
    emailVerified: boolean;
    /**
     * UAE PASS (16.6): null until linked. `verified` = SOP2/3; the EN / AR names prefill empty
     * name fields and are never editable. The Emirates ID number is never returned.
     */
    verifiedIdentity: { verified: boolean; nameEn: string | null; nameAr: string | null } | null;
    /**
     * When the account was made (ISO 8601). The apps skip "What's new" for releases that shipped
     * before it and the dashboard's first-visit story on its first day (ACA-2229).
     */
    createdAt: string | null;
  };
  memberships: {
    tenant: {
      id: string;
      name: string;
      slug: string;
      logoUrl: string | null;
      brandColor: string;
      /** The academy's home data region (ADR 0046): a registry id, e.g. `uae`. */
      dataRegion?: string;
    };
    personas: string[];
  }[];
  /** null until the session has an active academy (switch-tenant). */
  activeTenantId: string | null;
  personas: string[];
  grants: { role: string; scopePath: string; expiresAt: string | null }[];
  athleteId: string | null;
  staffId: string | null;
  consoleRole: string | null;
  /**
   * BL 3.1: the academy requires a second factor, the grace period is over and the member has
   * none. `grants` is empty until they enrol, but `consoleRole` still names their role so the
   * console keeps the session and sends them to the security page.
   */
  factorEnrolmentDue: boolean;
  /** A platform operator suspended the active academy: the apps show the "Suspended" screen. */
  academySuspended: boolean;
  /**
   * ACA-2778: the realm in use doesn't accept how this session signed in (or it is too old or idle
   * there): the session has no academy access and the apps send the person to that realm's
   * sign-in. `slug` is the academy's (its realm sign-in page), null for an organization (its
   * members reach its single sign-on from the email they sign in with). Null otherwise.
   */
  realmSignIn: { kind: string; id: string; slug: string | null } | null;
}

export const me = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/identity/me",
    tags: ["personal", "lock-open"],
  },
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
        avatarChoice: string | null;
        avatar: unknown;
        createdAt: Date | null;
      }>`
        SELECT name, email, image, locale, "emailVerified", "phoneNumber", "phoneNumberVerified",
               "preferredName", "avatarChoice", "avatar", "createdAt"
          FROM "user" WHERE id = ${internalUserId}`;
      // An old face id (migration 24) reads as its parts; anything off the allow-list is dropped.
      const avatar = avatarConfigWire(storedAvatar(user?.avatar, user?.avatarChoice));
      const verified = await verifiedIdentitiesOf([internalUserId]);
      const [first, ...rest] = (user?.name ?? (await callerName(a))).trim().split(/\s+/);
      // An official's session (authority principal) sees no academy, not even the list.
      const rows = a.principal === "authority" ? [] : await activeMembershipsOf(a.userID);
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
                  dataRegion: t.dataRegion,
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
          avatar,
          avatarUrl: user?.image ?? null,
          locale: user?.locale === "ar" ? "ar" : user?.locale === "ru" ? "ru" : "en",
          emailVerified: user?.emailVerified ?? false,
          verifiedIdentity: verified.get(internalUserId) ?? null,
          createdAt: user?.createdAt ? new Date(user.createdAt).toISOString() : null,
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
        consoleRole: meConsoleRole(a),
        factorEnrolmentDue: a.factorEnrolmentDue === true,
        academySuspended: a.tenantStatus === "suspended",
        realmSignIn: a.realmSignInRequired
          ? {
              kind: a.realmSignInRequired.kind,
              id: a.realmSignInRequired.id,
              slug:
                a.realmSignInRequired.kind === "academy"
                  ? (memberships.find((m) => m.tenant.id === a.realmSignInRequired?.id)?.tenant
                      .slug ?? null)
                  : null,
            }
          : null,
      };
    }),
);
