import { existsSync } from "node:fs";
import { join } from "node:path";

import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";

/*
 * Test fixtures for config: a small academy (tenant + root, a Pro trial plan) with an owner and a
 * parent, and a Platform Operator. AuthData is built by the server (synthetic-auth), never from
 * input.
 */

export interface ConfigAcademy {
  tenantId: string;
  slug: string;
  rootPath: string;
  owner: AuthData;
  parent: AuthData;
}

export async function configAcademy(
  label: string,
  businessType = "academy",
): Promise<ConfigAcademy> {
  const slug = testSlug(label);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug,
    name: `${label} academy`,
    businessType,
    brandColor: "#0E7C66",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
    defaultLocale: "ar",
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const parent = authAs({
    tenantID: t.tenantId,
    grants: [grant("parent_guardian", t.rootPath)],
  });
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  return { tenantId: t.tenantId, slug, rootPath: t.rootPath, owner, parent };
}

/** An operator who signed in with a second factor (spec 046, criterion 5.3). */
export const operatorAuth = (): AuthData => ({
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
});

export { idem };

/** The services/ directory (vitest runs from it under `encore test`). */
export function servicesDir(): string {
  const cwd = process.cwd();
  return existsSync(join(cwd, "platform", "config", "migrations")) ? cwd : join(cwd, "services");
}
