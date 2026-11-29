import { newPublicId } from "@academorix/db";
import { defineSettings } from "@academorix/settings";
import { support, tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "../../../../lib/testing";
import { addTestDefinitions } from "../modules/settings/services/registry";

/*
 * Test-only keys (`encore test` only): the product declares no secret, pii, plan-gated or
 * node-scope key yet, so the tests add these to exercise every rule of the framework.
 */
export const TEST_DEFINITIONS = defineSettings("notifications", {
  "zztest.provider.credentials": {
    type: "string",
    default: null,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "secret",
    i18n: { label: "test.label" },
    page: "zztest",
    group: "secrets",
    surfaces: ["console"],
  },
  "zztest.wps.employerId": {
    type: "string",
    default: "",
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    viewPermission: "settings.tenant.view",
    sensitivity: "pii",
    logReads: true,
    i18n: { label: "test.label" },
    page: "zztest",
    group: "pii",
    surfaces: ["console"],
  },
  "zztest.gated.limit": {
    type: "integer",
    default: 3,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    planGate: "business",
    i18n: { label: "test.label" },
    page: "zztest",
    group: "plan",
    surfaces: ["console"],
  },
  "zztest.node.ratio": {
    type: "integer",
    default: 10,
    scopes: ["tenant", "node"],
    permission: { tenant: "settings.tenant.edit", node: "safety.manage" },
    sensitivity: "public",
    lockable: true,
    i18n: { label: "test.label" },
    page: "zztest",
    group: "node",
    surfaces: ["console"],
  },
  "zztest.user.quietHours": {
    type: "boolean",
    default: false,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    perTenantUser: true,
    i18n: { label: "test.label" },
    page: "zztest",
    group: "user",
    surfaces: ["mobile"],
  },
});

export function installTestDefinitions() {
  addTestDefinitions([TEST_DEFINITIONS]);
}

/** A fresh academy with a branch and a team under it, and its owner / branch manager / coach. */
export async function provisionAcademy(label: string) {
  const slug = testSlug(label);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug,
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const branch = await tenancy.saveScopeNode(
    {
      idempotencyKey: `test-${newPublicId("event")}`,
      type: "branch",
      parentId: t.rootScopeId,
      name: "North",
    },
    { authData: owner },
  );
  const team = await tenancy.saveScopeNode(
    {
      idempotencyKey: `test-${newPublicId("event")}`,
      type: "team",
      parentId: branch.id,
      name: "U12",
    },
    { authData: owner },
  );
  const manager = authAs({
    tenantID: t.tenantId,
    grants: [grant("branch_manager", branch.path)],
  });
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", team.path)] });
  return { ...t, owner, manager, coach, branch, team };
}

/**
 * An operator (spec 046) who signed in with a second factor (criterion 5.3) and proved it just
 * now (the step-up an operator write asks for). `rosterOperator` puts the same user on the
 * roster with `platform_config`, which an operator write also needs.
 */
export const asOperator = <T extends object>(a: T): T =>
  ({
    ...a,
    operator: true,
    secondFactor: "totp",
    secondFactorAt: new Date().toISOString(),
  }) as T;

/** Put `a` on the operator roster (support, platform_config, billing) for a test. */
export async function rosterOperator(a: { userID: string }): Promise<void> {
  await support.ensurePreviewOperator({ userId: a.userID });
}

/** A reason that fits the 10–500 character rule of an operator write. */
export const OPERATOR_REASON = "settings test: operator write";
