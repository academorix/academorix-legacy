import { withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { forms, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import type { FormDocumentWire } from "../modules/forms/services/wire";
import { getOrm } from "../database/orm";

/*
 * Tenant isolation (service checklist) and the version rules: academy B gets not_found / zero
 * rows for A's forms; RLS is fail-closed; a draft never renders; v1 stays readable after v2.
 */
async function academy(prefix: string): Promise<AuthData> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const u = await identity.createUser({
    email: `${testSlug("frm")}@example.test`,
    name: "Owner Olsen",
    password: null,
    givenName: "Owner",
    familyName: "Olsen",
  });
  return authAs({ tenantID: t.tenantId, userID: u.userId, grants: [grant("owner", t.rootPath)] });
}

const document = (label: string): FormDocumentWire => ({
  format: 1,
  key: "registration",
  version: 1,
  title: { en: "Registration" },
  sections: [
    {
      id: "child",
      title: { en: "Child" },
      fields: [{ key: "name", kind: "text", label: { en: label }, required: true }],
    },
  ],
  submit: { target: "people.registration" },
});

describe("forms isolation", () => {
  let A: AuthData;
  let B: AuthData;

  beforeAll(async () => {
    A = await academy("fra");
    B = await academy("frb");
    await forms.saveDraft(
      { key: "registration", idempotencyKey: idem(), document: document("Name v1") },
      { authData: A },
    );
  });

  it("a draft never renders, even to its editor", async () => {
    await expect(
      forms.getPublishedForm({ key: "registration" }, { authData: A }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("publishing v1, then v2, keeps v1 readable", async () => {
    const v1 = await forms.publishForm(
      { key: "registration", idempotencyKey: idem() },
      { authData: A },
    );
    expect(v1).toMatchObject({ version: 1, status: "published" });
    const d2 = await forms.saveDraft(
      { key: "registration", idempotencyKey: idem(), document: document("Name v2") },
      { authData: A },
    );
    expect(d2).toMatchObject({ version: 2, status: "draft" });
    await forms.publishForm({ key: "registration", idempotencyKey: idem() }, { authData: A });

    const latest = await forms.getPublishedForm({ key: "registration" }, { authData: A });
    expect(latest.version).toBe(2);
    const old = await forms.getPublishedForm({ key: "registration", version: 1 }, { authData: A });
    expect(old.document.sections[0]!.fields[0]!.label).toEqual({ en: "Name v1" });
  });

  it("an idempotent retry of a publish does not publish twice", async () => {
    await forms.saveDraft(
      { key: "trial", idempotencyKey: idem(), document: { ...document("x"), key: "trial" } },
      { authData: A },
    );
    const key = idem();
    const a = await forms.publishForm({ key: "trial", idempotencyKey: key }, { authData: A });
    const b = await forms.publishForm({ key: "trial", idempotencyKey: key }, { authData: A });
    expect(b.id).toBe(a.id);
  });

  it("B sees none of A's forms and gets not_found for each", async () => {
    expect((await forms.listForms({ authData: B })).items).toEqual([]);
    await expect(
      forms.getPublishedForm({ key: "registration" }, { authData: B }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(forms.getDraft({ key: "registration" }, { authData: B })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      forms.publishForm({ key: "registration", idempotencyKey: idem() }, { authData: B }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a coach can read a published form but not edit or see drafts", async () => {
    const coach = authAs({
      tenantID: A.tenantID,
      grants: [grant("coach", A.grants[0]!.scopePath)],
    });
    await expect(
      forms.getPublishedForm({ key: "registration" }, { authData: coach }),
    ).resolves.toMatchObject({ version: 2 });
    await expect(
      forms.saveDraft(
        { key: "registration", idempotencyKey: idem(), document: document("x") },
        { authData: coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("discarding a draft keeps every published version; a coach can't discard", async () => {
    await forms.saveDraft(
      { key: "registration", idempotencyKey: idem(), document: document("Name v3") },
      { authData: A },
    );
    const coach = authAs({
      tenantID: A.tenantID,
      grants: [grant("coach", A.grants[0]!.scopePath)],
    });
    await expect(
      forms.discardDraft({ key: "registration", idempotencyKey: idem() }, { authData: coach }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      forms.discardDraft({ key: "registration", idempotencyKey: idem() }, { authData: B }),
    ).rejects.toMatchObject({ code: "not_found" });

    await forms.discardDraft({ key: "registration", idempotencyKey: idem() }, { authData: A });
    await expect(forms.getDraft({ key: "registration" }, { authData: A })).rejects.toMatchObject({
      code: "not_found",
    });
    const latest = await forms.getPublishedForm({ key: "registration" }, { authData: A });
    expect(latest.version).toBe(2);
    const listed = (await forms.listForms({ authData: A })).items.find(
      (f) => f.key === "registration",
    );
    expect(listed).toMatchObject({ publishedVersion: 2, draftVersion: null });
  });

  it("refuses an unknown submission target", async () => {
    await expect(
      forms.saveDraft(
        {
          key: "other",
          idempotencyKey: idem(),
          document: { ...document("x"), submit: { target: "billing.invoice" } },
        },
        { authData: A },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("discarding a draft leaves the published versions", async () => {
    await forms.saveDraft(
      { key: "registration", idempotencyKey: idem(), document: document("Name v3") },
      { authData: A },
    );
    await expect(
      forms.discardDraft({ key: "registration", idempotencyKey: idem() }, { authData: B }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      forms.discardDraft({ key: "registration", idempotencyKey: idem() }, { authData: A }),
    ).resolves.toEqual({ key: "registration", version: 3 });
    await expect(forms.getDraft({ key: "registration" }, { authData: A })).rejects.toMatchObject({
      code: "not_found",
    });
    const latest = await forms.getPublishedForm({ key: "registration" }, { authData: A });
    expect(latest.version).toBe(2);
  });

  it("a target uses the assigned form; submissions are checked against their version", async () => {
    const target = "people.registration";
    expect((await forms.formForTarget({ tenantId: A.tenantID!, target })).form).toBeNull();
    await expect(
      forms.assignForm(
        { target, formKey: "registration", idempotencyKey: idem() },
        { authData: B },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      forms.assignForm(
        { target: "enrollment.application", formKey: "registration", idempotencyKey: idem() },
        { authData: A },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await forms.assignForm(
      { target, formKey: "registration", idempotencyKey: idem() },
      { authData: A },
    );
    expect((await forms.listForms({ authData: A })).assignments).toEqual([
      { target, formKey: "registration" },
    ]);
    expect((await forms.listForms({ authData: B })).assignments).toEqual([]);
    const { form } = await forms.formForTarget({ tenantId: A.tenantID!, target });
    expect(form?.version).toBe(2);
    expect((await forms.formForTarget({ tenantId: B.tenantID!, target })).form).toBeNull();

    // v1 is still accepted (opened before v2 went out); a blank required answer is not.
    await expect(
      forms.checkSubmission({
        tenantId: A.tenantID!,
        target,
        key: "registration",
        version: 1,
        answers: { name: "Sam", extra: "dropped" },
      }),
    ).resolves.toEqual({ answers: { name: "Sam" } });
    await expect(
      forms.checkSubmission({
        tenantId: A.tenantID!,
        target,
        key: "registration",
        version: 2,
        answers: { name: "" },
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      forms.checkSubmission({
        tenantId: B.tenantID!,
        target,
        key: "registration",
        version: 2,
        answers: { name: "Sam" },
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    await forms.assignForm({ target, formKey: null, idempotencyKey: idem() }, { authData: A });
    expect((await forms.formForTarget({ tenantId: A.tenantID!, target })).form).toBeNull();
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const n = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*) AS n FROM form_definitions`),
    );
    expect(Number(n[0]!.n)).toBe(0);
  });
});
