import { fromPublicId } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { accounts as identity, tenancy } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { db } from "../../../infra/database";
import { devSignInAllowed } from "./dev-sign-in.action";

/*
 * `POST /dev/seed-authority` — LOCAL ONLY (the `/dev/sign-in` guard: Encore's local cloud, a
 * development or test environment; everywhere else `not_found`). Sign-in by realm's end-to-end
 * fixture for the Oversight app: one authority with verified hosts (no DNS: written as verified
 * by tenancy's own local-only seed), an administrator official and an inspector with an office
 * reach. Idempotent: run it again and it answers the same ids. Sign in with
 * `POST /dev/sign-in {email, method: "passkey"}` (an authority host takes passkey or SSO only).
 */

interface SeedAuthorityRequest {
  /** Default `nysa`. */
  slug?: string;
  /** Default `oversight.<slug>.localhost`, `register.<slug>.localhost`, `portal.<slug>.localhost`. */
  hosts?: { officials: string; register: string; portal: string };
}

export interface SeededAuthority {
  authorityId: string;
  hosts: { officials: string; register: string; portal: string };
  officials: { email: string; userId: string; role: string; admin: boolean }[];
}

export const seedAuthority = api(
  { expose: true, auth: false, method: "POST", path: "/dev/seed-authority", sensitive: true },
  async (req: SeedAuthorityRequest): Promise<SeededAuthority> =>
    guard(async () => {
      if (!devSignInAllowed(appMeta().environment))
        throw coded.notFound("identity_not_found", "not found");
      const slug = (req.slug ?? "nysa").toLowerCase();
      const hosts = req.hosts ?? {
        officials: `oversight.${slug}.localhost`,
        register: `register.${slug}.localhost`,
        portal: `portal.${slug}.localhost`,
      };
      const op = await identity.createUser({
        email: `ops@${slug}.test`,
        name: "Dev Operator",
        password: null,
        givenName: "Dev",
        familyName: "Operator",
        verified: true,
      });
      const { authorityId } = await tenancy.devSeedAuthority({
        slug,
        operatorId: op.userId,
        hosts,
      });
      const uuid = fromPublicId("authority", authorityId);
      const people = [
        {
          email: `chair@${slug}.test`,
          name: "Layla Chair",
          role: "chairman",
          admin: true,
          all: true,
        },
        {
          email: `inspector@${slug}.test`,
          name: "Omar Inspector",
          role: "inspector",
          admin: false,
          all: false,
        },
      ];
      const officials: SeededAuthority["officials"] = [];
      for (const p of people) {
        const [given, family] = p.name.split(" ");
        const u = await identity.createUser({
          email: p.email,
          name: p.name,
          password: null,
          givenName: given!,
          familyName: family!,
          verified: true,
        });
        await db.exec`
          INSERT INTO authority_members (authority_id, user_id, role, is_admin, all_reach, office_ids,
            area_ids, status, source, status_by)
          VALUES (${uuid}, ${u.userId}, ${p.role}, ${p.admin}, ${p.all},
            ${p.all ? [] : ["office-north"]}::text[], '{}'::text[], 'active', 'invite', 'admin')
          ON CONFLICT (authority_id, user_id) DO NOTHING`;
        officials.push({ email: p.email, userId: u.userId, role: p.role, admin: p.admin });
      }
      return { authorityId, hosts, officials };
    }),
);
