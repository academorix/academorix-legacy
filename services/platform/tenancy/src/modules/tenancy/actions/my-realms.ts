import { toPublicId, tryFromPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { identity } from "~encore/clients";

import { caller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { hostMap } from "../../../../../service-kit/host-map";
import { getOrm } from "../../../database/orm";
import { orderRealms, type MyRealmWire } from "./my-realms-rule";

/*
 * "My realms" (sign-in by realm, AuthRealmStates E "One account, two realms", CTO 28 Nov 2026):
 * after a sign-in on the platform host, the places the person holds, each opening on its own
 * address and never mixed.
 *
 *   GET /me/realms   →  { realms: [{ kind, id, name, names, role, host, logoUrl }] }
 *
 * ONLY the caller's own memberships, read from their session's user id (AuthData), never from
 * input: academies (identity memberships, active academies only), organizations (account_members)
 * and authorities (identity authority_members, active authorities only). An authority place is
 * listed without an authority session, and never with anything of the authority's beyond its
 * public facts (name, logo, its host): no reach, office, area, admin flag or record. No other
 * person's data. The role is a key (`coach`, `owner`, `inspector` …) the console words.
 */

interface TenantFacts {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
}

interface AccountFacts {
  id: string;
  name: string;
  slug: string | null;
  role: string;
  host: string | null;
}

interface AuthorityFacts {
  id: string;
  short_name: string;
  name: Record<string, string>;
  brand: { logoUrl?: string | null } | null;
  host: string | null;
}

/**
 * A uuid[] parameter as Postgres's array text (`{a,b}`), as tenancy's other raw reads bind one: the
 * ORM passes a JS array as separate values, so `ANY(?::uuid[])` got one bare uuid (22d r6).
 */
const pgArray = (uuids: readonly string[]): string => `{${uuids.join(",")}}`;

const hostOfSlug = (slug: string | null) => {
  const apex = hostMap().apex;
  return slug && apex ? `${slug}.${apex}` : null;
};

export const myRealms = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/me/realms" },
  async (): Promise<{ realms: MyRealmWire[] }> =>
    guard(async () => {
      const a = caller();
      const [{ memberships }, { memberships: officials }] = await Promise.all([
        identity.myMemberships(),
        identity.myAuthorityMemberships(),
      ]);
      const personasOf = new Map(memberships.map((m) => [m.tenantId, m.personas]));
      const tenantUuids = memberships
        .map((m) => tryFromPublicId("tenant", m.tenantId))
        .filter((u): u is string => u !== null);
      const roleOf = new Map(officials.map((o) => [o.authorityId, o.role]));
      const authorityUuids = officials
        .map((o) => tryFromPublicId("authority", o.authorityId))
        .filter((u): u is string => u !== null);
      const orm = await getOrm();
      const [tenants, accounts, authorities] = await withGlobal(orm, (em) =>
        Promise.all([
          tenantUuids.length
            ? em.execute<TenantFacts[]>(
                `SELECT id::text AS id, name, slug, logo_url FROM tenants
                  WHERE id = ANY(?::uuid[]) AND status = 'active'`,
                [pgArray(tenantUuids)],
              )
            : Promise.resolve([]),
          em.execute<AccountFacts[]>(
            `SELECT a.id::text AS id, a.name, a.slug, m.role,
                    (SELECT h.host FROM realm_hosts h
                      WHERE h.realm_kind = 'organization' AND h.realm_id = a.id
                        AND h.status = 'verified'
                      ORDER BY h.verified_at LIMIT 1) AS host
               FROM account_members m JOIN accounts a ON a.id = m.account_id
              WHERE m.user_id = ?`,
            [a.userID],
          ),
          authorityUuids.length
            ? em.execute<AuthorityFacts[]>(
                `SELECT au.id::text AS id, au.short_name, au.name, au.brand,
                        (SELECT h.host FROM realm_hosts h
                          WHERE h.realm_kind = 'authority' AND h.realm_id = au.id
                            AND h.status = 'verified'
                          ORDER BY (h.surface = 'officials') DESC, h.verified_at LIMIT 1) AS host
                   FROM authorities au
                  WHERE au.id = ANY(?::uuid[]) AND au.status = 'active'`,
                [pgArray(authorityUuids)],
              )
            : Promise.resolve([]),
        ]),
      );
      const realms: MyRealmWire[] = [
        ...tenants.map((t): MyRealmWire => {
          const id = toPublicId("tenant", t.id);
          return {
            kind: "academy",
            id,
            name: t.name,
            names: null,
            role: personasOf.get(id)?.[0] ?? "member",
            host: hostOfSlug(t.slug),
            logoUrl: t.logo_url,
          };
        }),
        ...accounts.map((o): MyRealmWire => ({
          kind: "organization",
          id: toPublicId("account", o.id),
          name: o.name,
          names: null,
          role: o.role,
          host: hostOfSlug(o.slug) ?? o.host,
          logoUrl: null,
        })),
        ...authorities.map((au): MyRealmWire => {
          const id = toPublicId("authority", au.id);
          return {
            kind: "authority",
            id,
            name: au.name["en"] ?? au.short_name,
            names: { ...au.name },
            role: roleOf.get(id) ?? "official",
            host: au.host,
            logoUrl: au.brand?.logoUrl ?? null,
          };
        }),
      ];
      return { realms: orderRealms(realms) };
    }),
);
