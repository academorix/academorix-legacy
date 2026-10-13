import { scopeCondition, withTenant } from "@academorix/db";
import { DOCUMENT_TYPES, type DocumentType } from "@academorix/domain";
import { api, APIError, type Query } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { athleteReach, visibleAthletes } from "./access";
import { DocumentRow, GuardianLinkRow, GuardianRow, TeamRefRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Command-center entity search (spec 056 X.5): athletes, guardians, teams and document records
 * the caller may already see in the console lists. Reach is the athlete list's (`athletes.view`
 * staff paths + a coach's teams); tenant and scope come from AuthData only. Document numbers
 * are never searched or returned. Branches and settings are searched client-side (no PII).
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

const MIN_QUERY = 2;
const hit = (needle: string, ...parts: (string | null | undefined)[]) =>
  parts.some((s) => s?.toLowerCase().includes(needle));
const docLabel = (type: string) => DOCUMENT_TYPES[type as DocumentType]?.label ?? type;

/** `GET /people/search?q=` — up to `limit` (1–10, default 5) hits per kind. `athletes.view`. */
export const search = api(
  { expose: true, auth: true, method: "GET", path: "/people/search" },
  async (req: SearchRequest): Promise<SearchResponseWire> =>
    guard(async () => {
      const a = tenantCaller();
      const reach = athleteReach(a);
      const needle = req.q?.trim().toLowerCase() ?? "";
      if (needle.length < MIN_QUERY) throw APIError.invalidArgument("q needs 2+ characters");
      if (needle.length > 80) throw APIError.invalidArgument("q is too long");
      if (
        req.limit !== undefined &&
        (!Number.isInteger(req.limit) || req.limit < 1 || req.limit > 10)
      )
        throw APIError.invalidArgument("limit is 1–10");
      const limit = req.limit ?? 5;
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const items: SearchHitWire[] = [];
        const athletes = (
          await visibleAthletes(em, a, reach, { status: { $ne: "archived" } })
        ).sort(
          (x, y) => x.lastName.localeCompare(y.lastName) || x.firstName.localeCompare(y.firstName),
        );
        const nameOf = new Map(
          athletes.map((x) => [x.id as string, `${x.firstName} ${x.lastName}`]),
        );
        for (const x of athletes
          .filter((x) => hit(needle, `${x.firstName} ${x.lastName}`))
          .slice(0, limit))
          items.push({
            kind: "athlete",
            id: x.id,
            title: `${x.firstName} ${x.lastName}`,
            subtitle: x.status,
            athleteId: x.id,
          });

        const ids = [...nameOf.keys()];
        if (ids.length) {
          const links = await em.find(GuardianLinkRow, { athleteId: { $in: ids as never[] } });
          const guardians = await em.find(GuardianRow, {
            userId: { $in: [...new Set(links.map((l) => l.userId as string))] as never[] },
          });
          let found = 0;
          for (const g of guardians) {
            const name = `${g.firstName} ${g.lastName}`;
            if (found >= limit) break;
            if (!hit(needle, name, g.email)) continue;
            found++;
            const child = links.find((l) => l.userId === g.userId)!.athleteId as string;
            items.push({
              kind: "guardian",
              id: g.userId,
              title: name,
              subtitle: nameOf.get(child) ?? null,
              athleteId: child,
            });
          }

          const docs = await em.find(DocumentRow, { athleteId: { $in: ids as never[] } });
          for (const d of docs
            .filter((d) => hit(needle, d.label, d.type, docLabel(d.type)))
            .slice(0, limit))
            items.push({
              kind: "document",
              id: d.id,
              title: d.label ?? docLabel(d.type),
              subtitle: nameOf.get(d.athleteId as string) ?? null,
              athleteId: d.athleteId as string,
            });
        }

        const teams = await em.find(
          TeamRefRow,
          { status: "active", ...scopeCondition(reach.paths) },
          { filters: { scope: false }, orderBy: { name: "asc" } },
        );
        for (const t of teams
          .filter((t) => hit(needle, t.name, t.ageGroup, t.sportKey))
          .slice(0, limit))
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
