/**
 * @file dsl-testing.ts
 * @description Test support for the safeguarding lead suites (ACA-2881, ACA-2885, ACA-2886): since
 * ACA-2886 only staff with in-date safeguarding training may be asked or accept, so every suite
 * that names someone first records their training the way the console does (safety's staff
 * directory, then a `safeguarding_training` credential saved, and so verified, by an owner).
 *
 * Purpose: one helper that gives a member a safeguarding training record ending on a given day,
 * and one that makes a real member: an identity account (the `user` row a signed-up person has)
 * with an active membership. identity's `activeMembers`, which the drawer lists candidates from
 * (ACA-2885), reads the account, so a membership for an id with no account is never offered.
 * Boundary: used only by iam's Encore suites; writes through safety's and identity's own endpoints
 * (safety as the academy's owner), never their tables. No endpoint here.
 * Runtime: `encore test` (iam service).
 * Governing contract: Linear ACA-2886.
 */
import { newPublicId } from "@academorix/db";
import { identity, safety } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";

/**
 * Put `userId` on the academy's staff directory and record their safeguarding training, ending on
 * `expiresOn` (`YYYY-MM-DD`; far ahead by default, a past day for a record that ran out). `owner`
 * is the academy's owner (the tenant comes from their AuthData). Returns the staff id.
 */
export async function recordSafeguardingTraining(
  owner: AuthData,
  userId: string,
  expiresOn = "2099-01-01",
): Promise<string> {
  const staffId = newPublicId("staff");
  await safety.syncStaff(
    { staffId, userId, name: "Staff member", title: "Coach" },
    { authData: owner },
  );
  await safety.saveCredential(
    {
      idempotencyKey: `test-${newPublicId("event")}`,
      staffId,
      kind: "safeguarding_training",
      issuer: "Test issuer",
      referenceLast4: "1234",
      issuedOn: "2020-01-01",
      expiresOn,
    },
    { authData: owner },
  );
  return staffId;
}

/** Put `userId` on the academy's staff directory with no safeguarding training at all. */
export async function recordStaffWithoutTraining(owner: AuthData, userId: string): Promise<void> {
  await safety.syncStaff(
    { staffId: newPublicId("staff"), userId, name: "Staff member", title: "Coach" },
    { authData: owner },
  );
}

/**
 * A real identity account with no academy (a verified address, no password, no mail sent), the
 * way a person exists before anyone adds them anywhere. Returns its public user id.
 */
export async function newAccount(): Promise<string> {
  const { userId } = await identity.createUser({
    email: `dsl-${newPublicId("event")}@example.test`,
    name: "Staff member",
    password: null,
    givenName: "Staff",
    familyName: "Member",
  });
  return userId;
}

/** A real member of the academy `tenantId`: an account and an active membership, no role yet. */
export async function newMember(tenantId: string): Promise<string> {
  const userId = await newAccount();
  await identity.addMembership({ userId, tenantId, personas: [], requireVerified: false });
  return userId;
}
