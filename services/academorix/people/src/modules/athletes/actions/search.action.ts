import { scopeCondition, withTenant } from "@academorix/db";
import {
  DOCUMENT_TYPES,
  likePattern,
  parseSearchRequest,
  type DocumentType,
} from "@academorix/domain";
import { raw } from "@mikro-orm/core";
import { api, type Query } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { athleteReach, visibleAthletes } from "../services/access.service";
import {
  DocumentRow,
  GuardianLinkRow,
  GuardianRow,
  TeamRefRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { gate } from "../../people/functions/gate.function";

/*
 * Command-center entity search (spec 056 X.5; the @academorix/domain `search` contract, row 2.69):
 * athletes, guardians, teams and document records the caller may already see in the console
 * lists. Every match runs in SQL behind a trigram GIN index (migration 9); reach is the athlete
 * list's (`athletes.view` staff paths + a coach's teams), applied to the matched rows only.
 * Tenant and scope come from AuthData only. Document numbers are never searched or returned.
 * Branches and settings are searched client-side (no PII).
 */

export type SearchHitKind = "athlete" | "guardian" | "team" | "document";

export interface SearchHitWire {
  kind: SearchHitKind;
  /** The record to open: athlete id, guardian user id, team id or document id. */
  id: string;
  title: string;
  subtitle: string | null;
  /** The athlete a guardian / document belongs to (or the athlete itself), for deep links. */
  athleteId: string | null;
}

export interface SearchResponseWire {
  items: SearchHitWire[];
}

interface SearchRequest {
  q: Query<"q">;
  limit?: Query<number, "limit">;
}

const docLabel = (type: string) => DOCUMENT_TYPES[type as DocumentType]?.label ?? type;
const nameOf = (x: { firstName: string; lastName: string }) => `${x.firstName} ${x.lastName}`;
/** `first_name || ' ' || last_name ILIKE ?` — exactly the expression migration 9 indexes. */
const fullNameMatches = (pattern: string) => ({
  [raw((al) => `(${al}.first_name || ' ' || ${al}.last_name) ILIKE ?`, [pattern])]: [],
});

/** `GET /people/search?q=` — up to `limit` (1–10, default 5) hits per kind. `athletes.view`. */
export const search = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/search" },
  async (req: SearchRequest): Promise<SearchResponseWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      const reach = athleteReach(a);
      const parsed = parseSearchRequest(req.q, req.limit);
      if ("error" in parsed) throw coded.invalidArgument("people_invalid_argument", parsed.error);
      const { term, limit } = parsed;
      const pattern = likePattern(term);
      const needle = term.toLowerCase();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const items: SearchHitWire[] = [];

        const athletes = (
          await visibleAthletes(em, a, reach, {
            status: { $ne: "archived" },
            ...fullNameMatches(pattern),
          })
        ).sort(
          (x, y) => x.lastName.localeCompare(y.lastName) || x.firstName.localeCompare(y.firstName),
        );
        for (const x of athletes.slice(0, limit))
          items.push({
            kind: "athlete",
            id: x.id,
            title: nameOf(x),
            subtitle: x.status,
            athleteId: x.id,
          });

        /** Of these athlete ids, the ones the athlete list shows, by name. */
        const visibleNames = async (ids: string[]) => {
          if (!ids.length) return new Map<string, string>();
          const rows = await visibleAthletes(em, a, reach, {
            status: { $ne: "archived" },
            id: { $in: [...new Set(ids)] as never[] },
          });
          return new Map(rows.map((x) => [x.id as string, nameOf(x)]));
        };

        const guardians = await em.find(
          GuardianRow,
          { $or: [fullNameMatches(pattern), { email: { $ilike: pattern } }] },
          { orderBy: { lastName: "asc", firstName: "asc" } },
        );
        if (guardians.length) {
          const links = await em.find(GuardianLinkRow, {
            userId: { $in: guardians.map((g) => g.userId) as never[] },
          });
          const seen = await visibleNames(links.map((l) => l.athleteId as string));
          let found = 0;
          for (const g of guardians) {
            if (found >= limit) break;
            const child = links.find(
              (l) => l.userId === g.userId && seen.has(l.athleteId as string),
            )?.athleteId as string | undefined;
            if (!child) continue;
            found++;
            items.push({
              kind: "guardian",
              id: g.userId,
              title: nameOf(g),
              subtitle: seen.get(child) ?? null,
              athleteId: child,
            });
          }
        }

        // Type words ("passport") match the catalogue, then filter by type; labels match in SQL.
        const types = Object.keys(DOCUMENT_TYPES).filter(
          (t) => t.includes(needle) || docLabel(t).toLowerCase().includes(needle),
        );
        const docs = await em.find(DocumentRow, {
          $or: [
            { label: { $ilike: pattern } },
            ...(types.length ? [{ type: { $in: types } }] : []),
          ],
        });
        if (docs.length) {
          const seen = await visibleNames(docs.map((d) => d.athleteId as string));
          for (const d of docs.filter((doc) => seen.has(doc.athleteId as string)).slice(0, limit))
            items.push({
              kind: "document",
              id: d.id,
              title: d.label ?? docLabel(d.type),
              subtitle: seen.get(d.athleteId as string) ?? null,
              athleteId: d.athleteId as string,
            });
        }

        const teams = await em.find(
          TeamRefRow,
          {
            status: "active",
            ...scopeCondition(reach.paths),
            $or: [
              { name: { $ilike: pattern } },
              { ageGroup: { $ilike: pattern } },
              { sportKey: { $ilike: pattern } },
            ],
          },
          { filters: { scope: false }, orderBy: { name: "asc" }, limit },
        );
        for (const t of teams)
          items.push({
            kind: "team",
            id: t.id,
            title: t.name,
            subtitle: t.branchName,
            athleteId: null,
          });
        return { items };
      });
    }),
);
