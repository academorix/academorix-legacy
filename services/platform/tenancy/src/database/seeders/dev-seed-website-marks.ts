import { marketing } from "~encore/clients";

import type { SiteAcademySpec } from "../../../../../lib/seed/site-world";

/*
 * The website step's verification marks (sites revamp wave 10, ./dev-seed-website.ts): the demo
 * academies' marks (board VerifiedMarksPublic) written to marketing's non-production stand-in for
 * the platform's verification source, so the local and staging sites show them. The whole set is
 * replaced on every run (idempotent). Production's step never reaches here with marks it could
 * keep: the endpoint refuses in production.
 */

export async function seedMarks(
  spec: SiteAcademySpec,
  run: { tenantId: string; staffIds: ReadonlyMap<string, string> },
): Promise<string | null> {
  const m = spec.marks;
  if (!m) return null;
  const coaches = m.coaches.flatMap((person) => {
    const id = run.staffIds.get(person);
    return id ? [id] : [];
  });
  const r = await marketing.setSiteDemoMarks({
    tenantId: run.tenantId,
    academy: m.academy,
    coaches,
  });
  return r.academy || r.coaches
    ? `${r.academy ? "verified academy" : "unverified academy"}, ${r.coaches} verified coaches`
    : "no marks";
}
