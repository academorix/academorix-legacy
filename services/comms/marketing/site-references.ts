import {
  isSiteV2,
  type SiteChoice,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteSectionV2,
} from "@academorix/domain";
import { api, type Query } from "encore.dev/api";
import { commerce, config, iam, scheduling, tenancy } from "~encore/clients";

import { can } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { inTenant, me } from "./shared";
import { tid } from "./tenant-sql";

/*
 * "Shown on the website" (plan sites-builder-2026-11-12 §3, review F1). The team, plan, trial and
 * branch screens show a chip when the PUBLISHED site names that record, so staff know a change
 * there changes the public site. Marketing answers which records; the owning service decides
 * which of them the caller may read (the same internal checks a save re-checks choices with), so
 * the answer never names a record the member can't see. Behind `sites.builder`.
 *
 *   GET /marketing/site/references?kind=team|plan|trial|branch   → { ids }
 *
 * The site room's admission for presence (plan §3) lives here too: `siteRecordAccess`.
 */

export type SiteReferenceKind = "team" | "plan" | "trial" | "branch";

/** Which live sections name a record of a kind, and the public id prefix of that kind. */
const KINDS: Record<SiteReferenceKind, { sections: string[]; prefix: string }> = {
  team: { sections: ["programmes", "schedule"], prefix: "tea_" },
  trial: { sections: ["trials"], prefix: "evt_" },
  plan: { sections: ["fees"], prefix: "pln_" },
  branch: { sections: ["branches"], prefix: "scp_" },
};

const isKind = (k: string): k is SiteReferenceKind => Object.hasOwn(KINDS, k);

type LiveSection = SiteSectionV2 & { items: SiteChoice[]; showFee?: boolean };

/** The live sections a visitor can see: hidden pages and hidden sections don't count. */
const visibleSections = (doc: SiteDocumentV2): LiveSection[] =>
  doc.pages
    .filter((p) => !p.hidden)
    .flatMap((p) => p.sections.filter((s) => !s.hidden && Array.isArray((s as LiveSection).items)))
    .map((s) => s as LiveSection);

/**
 * The refs of a kind a published document names (pure; exported for tests). Only a v2 document
 * chooses records; a classic one names none. Order of first appearance, no repeats.
 */
export function namedRefs(
  published: SiteDocument | SiteDocumentV2 | null,
  kind: SiteReferenceKind,
): string[] {
  if (!published || !isSiteV2(published)) return [];
  const { sections, prefix } = KINDS[kind];
  return [
    ...new Set(
      visibleSections(published)
        .filter((s) => sections.includes(s.kind))
        .flatMap((s) => s.items.map((c) => c.ref))
        .filter((r) => typeof r === "string" && r.startsWith(prefix)),
    ),
  ];
}

/** Teams whose programme card shows its plan's fee: their plans' prices are on the site too. */
const feeTeams = (published: SiteDocument | SiteDocumentV2 | null): string[] =>
  !published || !isSiteV2(published)
    ? []
    : [
        ...new Set(
          visibleSections(published)
            .filter((s) => s.kind === "programmes" && s.showFee)
            .flatMap((s) => s.items.map((c) => c.ref)),
        ),
      ];

/** Of `refs`, those the caller may read, as each owning service decides (caller's auth rides along). */
async function readable(kind: SiteReferenceKind, refs: string[]): Promise<Set<string>> {
  if (!refs.length) return new Set();
  switch (kind) {
    case "team":
    case "branch":
      return new Set((await tenancy.siteChoicesAllowed({ refs })).allowed);
    case "trial":
      return new Set((await scheduling.siteChoicesAllowed({ refs })).allowed);
    case "plan":
      return new Set((await commerce.siteChoicesAllowed({ refs })).allowed);
  }
}

/**
 * `GET /marketing/site/references?kind=` — the public ids of the records of that kind the
 * academy's published website names, limited to those the caller may read. Empty while
 * `sites.builder` is off, so the owning screens show no chip and need no flag of their own.
 */
export const siteReferences = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/site/references" },
  async (req: { kind: Query<"kind"> }): Promise<{ ids: string[] }> =>
    guard(async () => {
      const a = me();
      const kind = req.kind ?? "";
      if (!isKind(kind))
        throw coded.invalidArgument(
          "marketing_kind_team_plan_trial_or_branch",
          "kind: team, plan, trial or branch",
        );
      if (!(await config.capabilityFlag({ key: "sites.builder" })).on) return { ids: [] };
      const published = await inTenant(a, async (em) => {
        const [r] = await em.execute<{ published: SiteDocument | SiteDocumentV2 | null }[]>(
          `SELECT published FROM site_documents WHERE tenant_id = ?::uuid`,
          [tid(em)],
        );
        return r?.published ?? null;
      });
      let refs = namedRefs(published, kind);
      if (kind === "plan") {
        // A programme card with its fee shows the team's plan price: that plan is on the site too.
        const teams = feeTeams(published);
        if (teams.length) {
          const { teams: facts } = await tenancy.siteTeams({ tenantId: a.tenantID, refs: teams });
          refs = [...new Set([...refs, ...facts.flatMap((t) => t.fee?.planRef ?? [])])];
        }
      }
      const ok = await readable(kind, refs);
      return { ids: refs.filter((r) => ok.has(r)) };
    }),
);

/**
 * Presence admission for the Website editor's `site:<tenant id>` room (plan §3, presence
 * AGENTS.md: the owner decides). Readable only for the caller's own academy, with
 * `site.content.edit` (grants read from iam now, not the connection's copy) and `sites.builder`;
 * called as the member from presence's stream handler, at join and on every re-admission.
 */
export const siteRecordAccess = api(
  { expose: false, auth: true, method: "POST", path: "/internal/marketing/site-access" },
  async (req: { id: string }): Promise<{ readable: boolean }> =>
    guard(async () => {
      const a = me();
      if (req.id !== a.tenantID) return { readable: false };
      // A presence connection keeps the AuthData it opened with; re-admission must see the
      // member's grants as they are now, so a removed permission really drops them.
      const now = await iam.resolve({ userID: a.userID, tenantID: a.tenantID });
      const fresh = { ...a, grants: now.grants, grantedPaths: now.grantedPaths, permissions: [] };
      if (!can(fresh, "site.content.edit", null)) return { readable: false };
      return { readable: (await config.capabilityFlag({ key: "sites.builder" })).on };
    }),
);
