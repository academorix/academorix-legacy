import { newPublicId } from "@academorix/db";
import { tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";

/*
 * A small academy for commerce / finance / notifications tests: a UAE branch (5% VAT through
 * an AE entity) and a Riyadh branch (15% VAT + ZATCA through a KSA entity), and the people who
 * act on it. No secrets; every AuthData is built by the server for the test.
 */

export interface World {
  tenantId: string;
  rootPath: string;
  rootScopeId: string;
  dubai: { id: string; path: string };
  riyadh: { id: string; path: string };
  owner: AuthData;
  admin: AuthData;
  finance: AuthData;
  frontDesk: AuthData;
  family: AuthData;
  family2: AuthData;
  athleteId: string;
  athlete2Id: string;
}

export async function makeWorld(label = "w"): Promise<World> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    // A multi-sport academy carries every business-type feature, the front desk included (the
    // server refuses a module the type leaves out: ACA-2583, CTO ruling 2).
    businessType: "multi_sport",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia Owner",
  });
  const node = (name: string) =>
    tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name },
      { authData: owner },
    );
  const dubai = await node("Dubai Marina");
  const riyadh = await node("Riyadh North");
  const ae = await tenancy.createBusinessEntity(
    {
      idempotencyKey: idem(),
      legalName: "Elite Sports Academy LLC",
      country: "AE",
      type: "company",
      vatNumber: "100123456700003",
      crNumber: "CN-1234567",
      address: "Dubai Marina, Dubai",
    },
    { authData: owner },
  );
  await tenancy.updateBusinessEntity(
    { idempotencyKey: idem(), id: ae.id, patch: { assignedScopeIds: [t.rootScopeId] } },
    { authData: owner },
  );
  const sa = await tenancy.createBusinessEntity(
    {
      idempotencyKey: idem(),
      legalName: "شركة النخبة الرياضية",
      country: "SA",
      type: "company",
      vatNumber: "310122393500003",
      crNumber: "1010010000",
      address: "Riyadh",
    },
    { authData: owner },
  );
  await tenancy.updateBusinessEntity(
    { idempotencyKey: idem(), id: sa.id, patch: { assignedScopeIds: [riyadh.id] } },
    { authData: owner },
  );
  const as = (role: string, name: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, t.rootPath)], name });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    rootScopeId: t.rootScopeId,
    dubai: { id: dubai.id, path: dubai.path },
    riyadh: { id: riyadh.id, path: riyadh.path },
    owner,
    admin: as("admin", "Adam Admin"),
    finance: as("finance", "Farah Finance"),
    frontDesk: as("front_desk", "Fatima Desk"),
    family: as("guardian", "Khalid Parent"),
    family2: as("guardian", "Noor Parent"),
    athleteId: newPublicId("athlete"),
    athlete2Id: newPublicId("athlete"),
  };
}

/**
 * `base` as callers with no session of their own (ACA-3978): a chat's approved write and an outside
 * app over OAuth, shaped as identity's member AuthData for them (no session, no server label).
 */
export function noSessionCallers(base: AuthData): Record<string, AuthData> {
  const member: AuthData = { ...base, method: "bearer", sessionRef: null };
  delete member.actorLabel;
  return {
    "a chat's approved write": {
      ...member,
      readOnly: false,
      aiChannelWrite: { channel: "whatsapp", linkId: "acl_x" },
    },
    "an outside app over OAuth": member,
  };
}

/**
 * `base` in a support session (ACA-3978 p2): an operator acting for the member on the member's
 * signed-in session. An operator never proves the member's factor. The grant and session ids are
 * well-formed (`sag_…`, `ims_…`), so the impersonation guard can record the call through the
 * Support Service (its columns are uuids) and answer its own refusal, not `unavailable`.
 */
export function supportSession(base: AuthData): AuthData {
  return {
    ...base,
    method: "session_cookie",
    sessionRef: `sr_${newPublicId("event")}`,
    actingFor: {
      operatorUserID: newPublicId("user"),
      grantID: newPublicId("supportGrant"),
      grantScope: "academy",
      sessionID: newPublicId("impersonationSession"),
      special: false,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    },
  };
}
