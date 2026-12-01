import { beforeAll, describe, expect, it } from "vitest";
import { commerce, people } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, grant, idem } from "../../../../../../platform/service-kit/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * School billing accounts (ACA-783, slice 1): finance staff keep a school's account, attach
 * athletes with a split, and record purchase orders. Data model and admin only: no invoice is
 * touched. Another academy sees none of it and a family member is refused.
 */

let A: World;
let B: World;
let athleteA: string;
let athleteA2: string;
let athleteA3: string;
let athleteA4: string;
let athleteB: string;

const letters = () =>
  Math.random()
    .toString(36)
    .replace(/[^a-z]/g, "")
    .slice(0, 6) || "abcdef";

const newAthlete = async (who: AuthData, first: string) =>
  (
    await people.createAthlete(
      {
        idempotencyKey: idem(),
        athlete: {
          firstName: first,
          lastName: `Test${letters()}`,
          dateOfBirth: "2016-04-02",
          gender: "male",
        },
        // A pupil is under 18, and an athlete under 18 needs a guardian (athlete-drafts' minor rule).
        guardians: [
          {
            firstName: "Mona",
            lastName: `Parent${letters()}`,
            email: `parent.${letters()}@example.com`,
            phone: "+971 50 111 2222",
            relationship: "mother",
            communication: { channels: ["email"], language: "en" },
          },
        ],
        documents: [],
        enrollment: null,
        membership: null,
      },
      { authData: who },
    )
  ).athlete.id;

type SaveAccountRequest = Parameters<typeof commerce.saveBillingAccount>[0];
type AttachRequest = Parameters<typeof commerce.attachBillingAccountAthlete>[0];
type SaveOrderRequest = Parameters<typeof commerce.savePurchaseOrder>[0];

const saveAccount = (who: AuthData, over: Partial<SaveAccountRequest> = {}) =>
  commerce.saveBillingAccount(
    {
      idempotencyKey: idem(),
      legalName: "Al Noor International School",
      currency: "AED",
      contactName: "Mariam Bursar",
      contactEmail: "Bursar@Alnoor.example",
      termsDays: 45,
      ...over,
    },
    { authData: who },
  );

const attach = (who: AuthData, accountId: string, over: Partial<AttachRequest>) =>
  commerce.attachBillingAccountAthlete(
    {
      idempotencyKey: idem(),
      athleteId: athleteA,
      splitKind: "percent",
      splitValue: 50,
      validFrom: "2026-09-01",
      ...over,
      id: accountId,
    },
    { authData: who },
  );

const saveOrder = (who: AuthData, accountId: string, over: Partial<SaveOrderRequest> = {}) =>
  commerce.savePurchaseOrder(
    {
      idempotencyKey: idem(),
      number: "PO-2026-001",
      validFrom: "2026-09-01",
      ...over,
      id: accountId,
    },
    { authData: who },
  );

beforeAll(async () => {
  A = await makeWorld("schoola");
  B = await makeWorld("schoolb");
  athleteA = await newAthlete(A.owner, "Omar");
  athleteA2 = await newAthlete(A.owner, "Layla");
  athleteA3 = await newAthlete(A.owner, "Yusuf");
  athleteA4 = await newAthlete(A.owner, "Hana");
  athleteB = await newAthlete(B.owner, "Zaid");
});

describe("school billing accounts", () => {
  it("a finance manager limited to one branch is refused: school accounts are academy-wide and hold a contact's personal data", async () => {
    const acc = await saveAccount(A.finance, { legalName: "Branch limit school" });
    const branchOnly = authAs({
      tenantID: A.tenantId,
      grants: [grant("finance", A.dubai.path)],
      name: "Branch finance",
    });
    await expect(commerce.adminBillingAccounts({ authData: branchOnly })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(saveAccount(branchOnly)).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.billingAccountAthletes({ id: acc.id }, { authData: branchOnly }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    // The academy-wide finance role still reads it.
    expect(
      (await commerce.adminBillingAccounts({ authData: A.finance })).accounts.map((x) => x.id),
    ).toContain(acc.id);
  });

  it("an update that leaves the contact fields out keeps them; an empty string clears them", async () => {
    const acc = await saveAccount(A.finance, { legalName: "Keep contact school" });
    expect(acc.contactEmail).toBe("bursar@alnoor.example");
    const kept = await commerce.saveBillingAccount(
      {
        idempotencyKey: idem(),
        id: acc.id,
        legalName: "Keep contact school two",
        currency: "AED",
      },
      { authData: A.finance },
    );
    expect(kept).toMatchObject({
      contactName: "Mariam Bursar",
      contactEmail: "bursar@alnoor.example",
    });
    const cleared = await commerce.saveBillingAccount(
      {
        idempotencyKey: idem(),
        id: acc.id,
        legalName: "Keep contact school two",
        currency: "AED",
        contactName: "",
        contactEmail: "",
      },
      { authData: A.finance },
    );
    expect(cleared).toMatchObject({ contactName: null, contactEmail: null });
  });

  it("creates an account with defaults, tidies the contact, and lists it with counts", async () => {
    const acc = await saveAccount(A.finance);
    expect(acc).toMatchObject({
      kind: "school",
      legalName: "Al Noor International School",
      contactEmail: "bursar@alnoor.example",
      termsDays: 45,
      currency: "AED",
      status: "active",
      version: 1,
      athleteCount: 0,
      purchaseOrderCount: 0,
    });
    const defaults = await saveAccount(A.owner, { termsDays: undefined, legalName: "Defaults" });
    expect(defaults.termsDays).toBe(30);
    const list = await commerce.adminBillingAccounts({ authData: A.finance });
    expect(list.accounts.map((x) => x.id)).toContain(acc.id);
  });

  it("refuses bad input and a stale version; a replay with the same key is the same answer", async () => {
    await expect(saveAccount(A.owner, { legalName: " " })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(saveAccount(A.owner, { termsDays: 121 })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(saveAccount(A.owner, { currency: "dirham" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(saveAccount(A.owner, { contactEmail: "nope" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    const acc = await saveAccount(A.owner, { legalName: "Versioned school" });
    const key = idem();
    const body = { id: acc.id, legalName: "Versioned school 2", currency: "AED", version: 1 };
    const first = await commerce.saveBillingAccount(
      { idempotencyKey: key, ...body },
      {
        authData: A.owner,
      },
    );
    expect(first.version).toBe(2);
    const again = await commerce.saveBillingAccount(
      { idempotencyKey: key, ...body },
      {
        authData: A.owner,
      },
    );
    expect(again.version).toBe(2);
    await expect(
      commerce.saveBillingAccount(
        { idempotencyKey: idem(), ...body },
        {
          authData: A.owner,
        },
      ),
    ).rejects.toMatchObject({ code: "aborted" });
  });

  it("a family member is refused everywhere; another academy sees none of it", async () => {
    const acc = await saveAccount(A.owner, { legalName: "Private school" });
    await expect(commerce.adminBillingAccounts({ authData: A.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(saveAccount(A.family)).rejects.toMatchObject({ code: "permission_denied" });
    await expect(attach(A.family, acc.id, {})).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(saveOrder(A.family, acc.id)).rejects.toMatchObject({
      code: "permission_denied",
    });

    const bList = await commerce.adminBillingAccounts({ authData: B.owner });
    expect(bList.accounts.map((x) => x.id)).not.toContain(acc.id);
    await expect(
      commerce.billingAccountAthletes({ id: acc.id }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.adminPurchaseOrders({ id: acc.id }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(saveAccount(B.owner, { id: acc.id, legalName: "Takeover" })).rejects.toMatchObject(
      { code: "not_found" },
    );
    await expect(attach(B.owner, acc.id, { athleteId: athleteB })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("athletes on an account", () => {
  it("attaches with a percent split, updates the same start day, and counts the athlete", async () => {
    const acc = await saveAccount(A.owner, { legalName: "Percent school" });
    const first = await attach(A.owner, acc.id, { splitValue: 50 });
    expect(first).toMatchObject({
      athleteId: athleteA,
      splitKind: "percent",
      splitValue: 50,
      validFrom: "2026-09-01",
      validTo: null,
    });
    const changed = await attach(A.owner, acc.id, { splitValue: 70 });
    expect(changed.splitValue).toBe(70);
    const rows = await commerce.billingAccountAthletes({ id: acc.id }, { authData: A.owner });
    expect(rows.athletes).toHaveLength(1);
    const list = await commerce.adminBillingAccounts({ authData: A.owner });
    expect(list.accounts.find((x) => x.id === acc.id)?.athleteCount).toBe(1);
  });

  it("refuses an unknown athlete, another academy's athlete and a bad split", async () => {
    const acc = await saveAccount(A.owner, { legalName: "Unknown athlete school" });
    await expect(attach(A.owner, acc.id, { athleteId: A.athlete2Id })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(attach(A.owner, acc.id, { athleteId: athleteB })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(attach(A.owner, acc.id, { splitValue: 12.5 })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(attach(A.owner, acc.id, { splitValue: 101 })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(attach(A.owner, acc.id, { validTo: "2026-08-01" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("percent shares of one athlete across accounts may not total more than 100", async () => {
    const one = await saveAccount(A.owner, { legalName: "Share school one" });
    const two = await saveAccount(A.owner, { legalName: "Share sponsor two" });
    await attach(A.owner, one.id, { athleteId: athleteA2, splitValue: 60 });
    await expect(
      attach(A.owner, two.id, { athleteId: athleteA2, splitValue: 41 }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    // 40 makes exactly 100; lowering the first share (same start day) makes room again.
    await attach(A.owner, two.id, { athleteId: athleteA2, splitValue: 40 });
    await expect(
      attach(A.owner, one.id, { athleteId: athleteA2, splitValue: 61 }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a fixed split in minor units is kept as an integer and is not part of the percent total", async () => {
    const acc = await saveAccount(A.owner, { legalName: "Fixed school" });
    const other = await saveAccount(A.owner, { legalName: "Fixed other" });
    await attach(A.owner, other.id, { athleteId: athleteA3, splitValue: 100 });
    const fixed = await attach(A.owner, acc.id, {
      athleteId: athleteA3,
      splitKind: "fixed_minor",
      splitValue: 25_000,
    });
    expect(fixed).toMatchObject({ splitKind: "fixed_minor", splitValue: 25_000 });
    await expect(
      attach(A.owner, acc.id, { athleteId: athleteA3, splitKind: "fixed_minor", splitValue: 1.5 }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    // The currency of an account with a fixed share cannot change.
    await expect(
      saveAccount(A.owner, { id: acc.id, legalName: "Fixed school", currency: "SAR" }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("detach removes the share; detaching again says it is not attached; archived accounts take no athletes", async () => {
    const acc = await saveAccount(A.owner, { legalName: "Detach school" });
    await attach(A.owner, acc.id, { athleteId: athleteA4 });
    const gone = await commerce.detachBillingAccountAthlete(
      { id: acc.id, athleteId: athleteA4, idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(gone.detached).toBe(1);
    const rows = await commerce.billingAccountAthletes({ id: acc.id }, { authData: A.owner });
    expect(rows.athletes).toHaveLength(0);
    await expect(
      commerce.detachBillingAccountAthlete(
        { id: acc.id, athleteId: athleteA4, idempotencyKey: idem() },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    await saveAccount(A.owner, {
      id: acc.id,
      legalName: "Detach school",
      status: "archived",
    });
    await expect(attach(A.owner, acc.id, { athleteId: athleteA4 })).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });
});

describe("purchase orders", () => {
  it("creates a purchase order with a stored limit, updates it, and the number is unique per account", async () => {
    const acc = await saveAccount(A.owner, { legalName: "PO school" });
    const po = await saveOrder(A.finance, acc.id, { capMinor: 500_000 });
    expect(po).toMatchObject({
      accountId: acc.id,
      number: "PO-2026-001",
      capMinor: 500_000,
      status: "open",
      version: 1,
    });
    await expect(saveOrder(A.finance, acc.id)).rejects.toMatchObject({
      code: "already_exists",
    });
    // The same number on another account is fine.
    const other = await saveAccount(A.owner, { legalName: "PO other school" });
    await saveOrder(A.finance, other.id);

    const updated = await saveOrder(A.finance, acc.id, {
      purchaseOrderId: po.id,
      capMinor: null,
      status: "closed",
      version: 1,
    });
    expect(updated).toMatchObject({ capMinor: null, status: "closed", version: 2 });
    await expect(
      saveOrder(A.finance, acc.id, { purchaseOrderId: po.id, version: 1 }),
    ).rejects.toMatchObject({ code: "aborted" });

    const list = await commerce.adminPurchaseOrders({ id: acc.id }, { authData: A.finance });
    expect(list.purchaseOrders.map((x) => x.id)).toEqual([po.id]);
    const accounts = await commerce.adminBillingAccounts({ authData: A.finance });
    expect(accounts.accounts.find((x) => x.id === acc.id)?.purchaseOrderCount).toBe(1);
  });

  it("refuses a bad limit, bad dates and a purchase order on an archived account", async () => {
    const acc = await saveAccount(A.owner, { legalName: "PO checks school" });
    await expect(saveOrder(A.owner, acc.id, { capMinor: -1 })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(saveOrder(A.owner, acc.id, { capMinor: 10.5 })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(saveOrder(A.owner, acc.id, { validTo: "2026-01-01" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(saveOrder(A.owner, acc.id, { number: " " })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await saveAccount(A.owner, { id: acc.id, legalName: "PO checks school", status: "archived" });
    await expect(saveOrder(A.owner, acc.id)).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });
});
