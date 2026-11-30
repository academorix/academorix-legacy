import { SITE_POLICY_RECORD_KINDS } from "@academorix/domain";
import { commerce, marketing } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import type { SiteAcademySpec } from "../../lib/seed/site-world";

/*
 * The website step's legal words (sites revamp wave 3h, ./dev-seed-website.ts): the three policies
 * published from the platform's templates (a site goes live only with a published privacy policy,
 * so this runs BEFORE the document is published), the trial setting (free or its price) and the VAT
 * note. The VAT note is never invented: it follows what Finance has confirmed for the academy
 * (registered: "Prices include VAT"; not registered: "This academy does not charge VAT";
 * unconfirmed: no note).
 *
 * Idempotent: a policy that already has a published version is left alone, the trial setting and
 * the note are saved only when they differ from what is stored.
 */

type Caller = { authData: AuthData };

export async function seedLegal(
  spec: SiteAcademySpec,
  ctx: { tenantId: string; owner: Caller; key: (...parts: string[]) => string },
): Promise<string | null> {
  const done: string[] = [];
  const before = await marketing.sitePolicies(ctx.owner);
  for (const kind of SITE_POLICY_RECORD_KINDS) {
    const row = before.policies.find((p) => p.kind === kind);
    if (row?.live) continue;
    await marketing.startSitePolicy(
      { idempotencyKey: ctx.key("policy-start", kind), kind },
      ctx.owner,
    );
    await marketing.publishSitePolicy(
      { idempotencyKey: ctx.key("policy-publish", kind), kind },
      ctx.owner,
    );
    done.push(kind);
  }
  const finance = await commerce.siteVatFacts({ tenantId: ctx.tenantId }).catch(() => null);
  const vatNote =
    finance?.status === "registered"
      ? ("included" as const)
      : finance?.status === "not_registered"
        ? ("none" as const)
        : null;
  const trial = spec.terms.trial;
  const have = before.terms;
  if (JSON.stringify(have.trial) !== JSON.stringify(trial) || have.vatNote !== vatNote) {
    await marketing.saveSiteTerms(
      {
        idempotencyKey: ctx.key("trial-terms", JSON.stringify(trial), String(vatNote)),
        trial,
        vatNote,
      },
      ctx.owner,
    );
    done.push(`trial ${trial.kind}${vatNote ? `, VAT note ${vatNote}` : ""}`);
  }
  return done.length ? done.join(", ") : null;
}
