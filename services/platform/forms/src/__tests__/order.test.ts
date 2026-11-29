import { newPublicId } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { forms, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { auditRecorded } from "../../../audit/src/infra/topics";
import type { FormDocumentWire } from "../modules/forms/services/wire";

/*
 * The order of the four writes of this service (save a draft, publish, discard, assign a form to
 * a target) and of the reads in front of them, pinned through what a caller and the audit topic
 * can see:
 *
 *   tenant caller  ->  permission at the academy ROOT  ->  input checks (prepare)
 *                  ->  Idempotency-Key checks and replay lookup  ->  one transaction
 *                  ->  audit (once, after the commit)  ->  answer
 *
 * Permission comes before the input check and before the key; the input check comes before the
 * key; a replay runs nothing (no second row, no second audit line); a failure stores and audits
 * nothing. The permission is checked at the academy root, not "anywhere the caller holds it": a
 * grant on a branch alone is refused. An unassign that changes nothing is still audited (before
 * null, after null). The order is a safety property (a replay must never answer a caller who lost
 * the right, ADR 0050 decision 3), so any change to how these endpoints are built, by hand or by
 * the service generator, must keep every case here green without editing it.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("missing_permission", ...), if any. */
  stable: string | undefined;
  issues: string[] | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[]; issues?: string[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
      issues: err.details?.issues,
    };
  }
};

/**
 * Several calls started together: every promise gets its handler in the same tick, so a call that
 * is refused early is never left un-awaited (an un-awaited rejection is an unhandled rejection
 * and fails the run) while an earlier one is still being awaited.
 */
const failures = (ps: Promise<unknown>[]) => Promise.all(ps.map(failure));

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
const noKey = "";

const MISSING_KEY = "Idempotency-Key header is required";

const missingKey = {
  code: "invalid_argument",
  message: MISSING_KEY,
  stable: "idempotency_key_required",
  issues: undefined,
};

const denied = (permission: "settings.tenant.view" | "settings.tenant.edit") => ({
  code: "permission_denied",
  message: `missing permission ${permission}`,
  stable: "missing_permission",
  issues: undefined,
});

const REGISTRATION = "people.registration";
const ENROLLMENT = "enrollment.application";

const doc = (label: string, target = REGISTRATION): FormDocumentWire => ({
  format: 1,
  key: "ignored",
  version: 99,
  title: { en: "Registration" },
  sections: [
    {
      id: "child",
      title: { en: "Child" },
      fields: [{ key: "name", kind: "text", label: { en: label }, required: true }],
    },
  ],
  submit: { target },
});

interface World {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  /** A coach: no settings permission at all; may still read a published form (any member). */
  coach: AuthData;
  /** The owner role, granted on a branch only: not the academy root. */
  branchOwner: AuthData;
  /** No grants at all, so no root. */
  nobody: AuthData;
}

// One tenant per case, so a list or an audit count never carries another case's rows.
async function world(): Promise<World> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "order group",
    slug: testSlug("frm"),
    name: "order academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)], name: "owner" }),
    coach: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)], name: "coach" }),
    branchOwner: authAs({
      tenantID: t.tenantId,
      grants: [grant("owner", `${t.rootPath}.north`)],
      name: "branch owner",
    }),
    nobody: authAs({ tenantID: t.tenantId, grants: [], name: "nobody" }),
  };
}

describe("order of the form writes", () => {
  const audits = vi.spyOn(auditRecorded, "publish");

  // Braces: a hook that returns a function has it called as its teardown, and the spy is one.
  beforeAll(() => {
    audits.mockClear();
  });
  afterAll(() => {
    audits.mockRestore();
  });

  /** The forms audit lines this tenant published, oldest first. */
  const lines = (tenantId: string, action?: string) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter(
        (m) =>
          m.tenantId === tenantId &&
          m.action.startsWith("form_definition.") &&
          (!action || m.action === action),
      );

  const save = (w: World, key: string, label = "Name", target = REGISTRATION, k = idem()) =>
    forms.saveDraft(
      { key, idempotencyKey: k, document: doc(label, target) },
      { authData: w.owner },
    );
  const publish = (w: World, key: string, k = idem()) =>
    forms.publishForm({ key, idempotencyKey: k }, { authData: w.owner });

  it("O1 permission is checked before the key", async () => {
    const w = await world();
    await save(w, "registration");

    // A coach with no key is told about the permission, on every write.
    for (const r of await failures([
      forms.saveDraft(
        { key: "registration", idempotencyKey: noKey, document: doc("x") },
        { authData: w.coach },
      ),
      forms.publishForm({ key: "registration", idempotencyKey: noKey }, { authData: w.coach }),
      forms.discardDraft({ key: "registration", idempotencyKey: noKey }, { authData: w.coach }),
      forms.assignForm(
        { target: REGISTRATION, idempotencyKey: noKey, formKey: "registration" },
        { authData: w.coach },
      ),
    ]))
      expect(r).toEqual(denied("settings.tenant.edit"));

    // The owner with no key is told about the key.
    for (const r of await failures([
      forms.saveDraft(
        { key: "registration", idempotencyKey: noKey, document: doc("x") },
        { authData: w.owner },
      ),
      forms.publishForm({ key: "registration", idempotencyKey: noKey }, { authData: w.owner }),
      forms.discardDraft({ key: "registration", idempotencyKey: noKey }, { authData: w.owner }),
      forms.assignForm(
        { target: REGISTRATION, idempotencyKey: noKey, formKey: "registration" },
        { authData: w.owner },
      ),
    ]))
      expect(r).toEqual(missingKey);

    // Only the first save was audited; nothing above ran.
    expect(lines(w.tenantId)).toHaveLength(1);
  });

  it("O2 the input is checked after the permission and before the key", async () => {
    const w = await world();
    const notKey = {
      code: "invalid_argument",
      message: "not a form key",
      stable: "forms_not_form_key",
      issues: undefined,
    };
    const notTarget = {
      code: "invalid_argument",
      message: "not a form target",
      stable: "forms_not_form_target",
      issues: undefined,
    };

    // A malformed form key and no Idempotency-Key: the key error is not the answer.
    for (const r of await failures([
      forms.saveDraft(
        { key: "1bad", idempotencyKey: noKey, document: doc("x") },
        { authData: w.owner },
      ),
      forms.publishForm({ key: "1bad", idempotencyKey: noKey }, { authData: w.owner }),
      forms.discardDraft({ key: "1bad", idempotencyKey: noKey }, { authData: w.owner }),
      forms.assignForm(
        { target: REGISTRATION, idempotencyKey: noKey, formKey: "1bad" },
        { authData: w.owner },
      ),
    ]))
      expect(r).toEqual(notKey);

    // An unknown target is checked first, then the form key.
    expect(
      await failure(
        forms.assignForm(
          { target: "nowhere", idempotencyKey: noKey, formKey: "1bad" },
          { authData: w.owner },
        ),
      ),
    ).toEqual(notTarget);
    // A well-formed request, no key: now the key message.
    expect(
      await failure(
        forms.assignForm(
          { target: REGISTRATION, idempotencyKey: noKey, formKey: null },
          { authData: w.owner },
        ),
      ),
    ).toEqual(missingKey);

    // The two reads refuse a malformed key before the database; the coach's permission still
    // comes first on the draft (the published form is open to any member).
    expect(await failure(forms.getDraft({ key: "1bad" }, { authData: w.owner }))).toEqual(notKey);
    expect(await failure(forms.getPublishedForm({ key: "1bad" }, { authData: w.coach }))).toEqual(
      notKey,
    );
    expect(await failure(forms.getDraft({ key: "1bad" }, { authData: w.coach }))).toEqual(
      denied("settings.tenant.view"),
    );
    // And so does a write: permission, then the input.
    expect(
      await failure(
        forms.publishForm({ key: "1bad", idempotencyKey: noKey }, { authData: w.coach }),
      ),
    ).toEqual(denied("settings.tenant.edit"));
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O3 the permission is checked at the academy root, not anywhere", async () => {
    const w = await world();
    await save(w, "registration");
    const before = lines(w.tenantId).length;

    // The owner role granted on a branch only holds the permission "somewhere", not at the root:
    // refused on the reads and on every write (a `scope: null` check would admit it).
    expect(await failure(forms.listForms({ authData: w.branchOwner }))).toEqual(
      denied("settings.tenant.view"),
    );
    expect(
      await failure(forms.getDraft({ key: "registration" }, { authData: w.branchOwner })),
    ).toEqual(denied("settings.tenant.view"));
    for (const r of await failures([
      forms.saveDraft(
        { key: "registration", idempotencyKey: idem(), document: doc("x") },
        { authData: w.branchOwner },
      ),
      forms.publishForm(
        { key: "registration", idempotencyKey: idem() },
        { authData: w.branchOwner },
      ),
      forms.discardDraft(
        { key: "registration", idempotencyKey: idem() },
        { authData: w.branchOwner },
      ),
      forms.assignForm(
        { target: REGISTRATION, idempotencyKey: idem(), formKey: "registration" },
        { authData: w.branchOwner },
      ),
    ]))
      expect(r).toEqual(denied("settings.tenant.edit"));

    // A caller with no grants has no root at all: its own code, before any permission check.
    const nothing = {
      code: "permission_denied",
      message: "missing permission",
      stable: "forms_missing_permission",
      issues: undefined,
    };
    expect(await failure(forms.listForms({ authData: w.nobody }))).toEqual(nothing);
    expect(
      await failure(
        forms.saveDraft(
          { key: "registration", idempotencyKey: idem(), document: doc("x") },
          { authData: w.nobody },
        ),
      ),
    ).toEqual(nothing);

    // The root-scope owner passes, and the refused calls changed nothing.
    expect(await failure(forms.listForms({ authData: w.owner }))).toBe("ok");
    expect(lines(w.tenantId)).toHaveLength(before);
    const list = await forms.listForms({ authData: w.owner });
    expect(list.items.map((i) => [i.key, i.draftVersion])).toEqual([["registration", 1]]);
  });

  it("O4 a replay returns the first answer and runs nothing, on every write", async () => {
    const w = await world();

    const k1 = idem();
    const saved = await save(w, "registration", "Name", REGISTRATION, k1);
    expect(await save(w, "registration", "Name", REGISTRATION, k1)).toEqual(saved);
    expect((await forms.listForms({ authData: w.owner })).items).toHaveLength(1);
    const savedLines = lines(w.tenantId, "form_definition.draft_saved");
    expect(savedLines).toHaveLength(1);
    expect(savedLines[0]).toMatchObject({ idempotencyKey: k1, target: { id: saved.id } });

    const k2 = idem();
    const published = await publish(w, "registration", k2);
    expect(await publish(w, "registration", k2)).toEqual(published);
    expect(published).toMatchObject({ version: 1, status: "published" });
    expect(lines(w.tenantId, "form_definition.published")).toHaveLength(1);

    const k3 = idem();
    const assign = (k: string) =>
      forms.assignForm(
        { target: REGISTRATION, idempotencyKey: k, formKey: "registration" },
        { authData: w.owner },
      );
    const assigned = await assign(k3);
    expect(await assign(k3)).toEqual(assigned);
    expect(assigned).toEqual({ target: REGISTRATION, formKey: "registration" });
    expect(lines(w.tenantId, "form_definition.assigned")).toHaveLength(1);

    // A discard replayed would be not_found on the second run (the draft is gone): it answers the
    // first body instead and records one line.
    const second = await save(w, "registration", "Name v2");
    expect(second.version).toBe(2);
    const k4 = idem();
    const discard = () =>
      forms.discardDraft({ key: "registration", idempotencyKey: k4 }, { authData: w.owner });
    const gone = await discard();
    expect(gone).toEqual({ key: "registration", version: 2 });
    expect(await discard()).toEqual(gone);
    expect(lines(w.tenantId, "form_definition.draft_discarded")).toHaveLength(1);
    const list = await forms.listForms({ authData: w.owner });
    expect(list.items[0]).toMatchObject({ publishedVersion: 1, draftVersion: null });

    expect(lines(w.tenantId)).toHaveLength(1 + 1 + 1 + 1 + 1);
  });

  it("O5 permission is checked before a replay is served, and a replay is per caller", async () => {
    const w = await world();
    const userID = newPublicId("user");
    const asOwner = authAs({
      tenantID: w.tenantId,
      userID,
      grants: [grant("owner", w.rootPath)],
      name: "member",
    });
    const asCoach = authAs({
      tenantID: w.tenantId,
      userID,
      grants: [grant("coach", w.rootPath)],
      name: "member",
    });
    const key = idem();
    const stored = await forms.saveDraft(
      { key: "registration", idempotencyKey: key, document: doc("first") },
      { authData: asOwner },
    );
    expect(stored.document.sections[0]!.fields[0]!.label).toEqual({ en: "first" });

    // The same member, the same key, the right withdrawn: refused, not the stored body.
    expect(
      await failure(
        forms.saveDraft(
          { key: "registration", idempotencyKey: key, document: doc("first") },
          { authData: asCoach },
        ),
      ),
    ).toEqual(denied("settings.tenant.edit"));
    expect(lines(w.tenantId)).toHaveLength(1);

    // Another owner with the same key is not served the first owner's body: the write runs.
    const other = authAs({
      tenantID: w.tenantId,
      grants: [grant("owner", w.rootPath)],
      name: "other owner",
    });
    const mine = await forms.saveDraft(
      { key: "registration", idempotencyKey: key, document: doc("second") },
      { authData: other },
    );
    expect(mine.document.sections[0]!.fields[0]!.label).toEqual({ en: "second" });
    expect(lines(w.tenantId, "form_definition.draft_saved")).toHaveLength(2);
  });

  it("O6 the operation names the form or target: one key, many forms", async () => {
    const w = await world();
    const k = idem();

    const a = await save(w, "alpha", "A", REGISTRATION, k);
    const b = await save(w, "beta", "B", ENROLLMENT, k);
    expect(a.key).toBe("alpha");
    expect(b.key).toBe("beta");
    expect(a.id).not.toBe(b.id);
    expect(lines(w.tenantId, "form_definition.draft_saved")).toHaveLength(2);

    const pa = await publish(w, "alpha", k);
    const pb = await publish(w, "beta", k);
    expect([pa.key, pb.key]).toEqual(["alpha", "beta"]);
    expect(lines(w.tenantId, "form_definition.published")).toHaveLength(2);

    const ra = await forms.assignForm(
      { target: REGISTRATION, idempotencyKey: k, formKey: "alpha" },
      { authData: w.owner },
    );
    const rb = await forms.assignForm(
      { target: ENROLLMENT, idempotencyKey: k, formKey: "beta" },
      { authData: w.owner },
    );
    expect(ra).toEqual({ target: REGISTRATION, formKey: "alpha" });
    expect(rb).toEqual({ target: ENROLLMENT, formKey: "beta" });
    expect(lines(w.tenantId, "form_definition.assigned")).toHaveLength(2);
    const list = await forms.listForms({ authData: w.owner });
    expect(list.assignments).toEqual([
      { target: ENROLLMENT, formKey: "beta" },
      { target: REGISTRATION, formKey: "alpha" },
    ]);

    // Discard: one key for two forms' drafts removes both.
    await save(w, "alpha", "A2");
    await save(w, "beta", "B2", ENROLLMENT);
    const da = await forms.discardDraft({ key: "alpha", idempotencyKey: k }, { authData: w.owner });
    const db = await forms.discardDraft({ key: "beta", idempotencyKey: k }, { authData: w.owner });
    expect([da.key, db.key]).toEqual(["alpha", "beta"]);
    expect(lines(w.tenantId, "form_definition.draft_discarded")).toHaveLength(2);
  });

  it("O7 each write audits once, with its own action, target and changes", async () => {
    const w = await world();
    const root = w.rootPath.split(".")[0]!;

    const k1 = idem();
    const saved = await save(w, "registration", "Name", REGISTRATION, k1);
    const savedLines = lines(w.tenantId, "form_definition.draft_saved");
    expect(savedLines).toHaveLength(1);
    expect(savedLines[0]).toMatchObject({
      scopePath: root,
      idempotencyKey: k1,
      target: { type: "form_definition", id: saved.id },
    });
    expect(savedLines[0]!.changes).toMatchObject([
      { field: "key", after: "registration", class: "public" },
      { field: "version", after: 1, class: "public" },
      { field: "fields", after: 1, class: "public" },
    ]);

    const k2 = idem();
    const published = await publish(w, "registration", k2);
    const publishedLines = lines(w.tenantId, "form_definition.published");
    expect(publishedLines).toHaveLength(1);
    expect(publishedLines[0]).toMatchObject({
      scopePath: root,
      idempotencyKey: k2,
      target: { type: "form_definition", id: published.id },
    });
    expect(publishedLines[0]!.changes).toMatchObject([
      { field: "key", after: "registration", class: "public" },
      { field: "version", after: 1, class: "public" },
    ]);

    const k3 = idem();
    await forms.assignForm(
      { target: REGISTRATION, idempotencyKey: k3, formKey: "registration" },
      { authData: w.owner },
    );
    const assignedLines = lines(w.tenantId, "form_definition.assigned");
    expect(assignedLines).toHaveLength(1);
    expect(assignedLines[0]).toMatchObject({
      scopePath: root,
      idempotencyKey: k3,
      target: { type: "form_definition", id: REGISTRATION },
    });
    expect(assignedLines[0]!.changes).toMatchObject([
      { field: "formKey", before: null, after: "registration", class: "public" },
    ]);

    const draft = await save(w, "registration", "Name v2");
    const k4 = idem();
    await forms.discardDraft({ key: "registration", idempotencyKey: k4 }, { authData: w.owner });
    const discardedLines = lines(w.tenantId, "form_definition.draft_discarded");
    expect(discardedLines).toHaveLength(1);
    expect(discardedLines[0]).toMatchObject({
      scopePath: root,
      idempotencyKey: k4,
      target: { type: "form_definition", id: draft.id },
    });
    expect(discardedLines[0]!.changes).toMatchObject([
      { field: "key", before: "registration", class: "public" },
      { field: "version", before: 2, class: "public" },
    ]);
  });

  it("O8 a refused write stores nothing and audits nothing", async () => {
    const w = await world();

    // No draft to publish or discard.
    for (const r of await failures([
      forms.publishForm({ key: "registration", idempotencyKey: idem() }, { authData: w.owner }),
      forms.discardDraft({ key: "registration", idempotencyKey: idem() }, { authData: w.owner }),
    ]))
      expect(r).toMatchObject({
        code: "not_found",
        stable: "forms_form_draft_not_found",
      });

    // A document the schema refuses: the issues come back, no row is made, and the refusal is not
    // remembered: the same Idempotency-Key still runs the corrected document.
    const key = idem();
    const bad = await failure(
      forms.saveDraft(
        { key: "registration", idempotencyKey: key, document: doc("x", "nowhere") },
        { authData: w.owner },
      ),
    );
    expect(bad).toMatchObject({ code: "invalid_argument", stable: "forms_invalid_argument" });
    expect((bad as Stable).issues?.length).toBeGreaterThan(0);
    expect((await forms.listForms({ authData: w.owner })).items).toEqual([]);
    expect(lines(w.tenantId)).toHaveLength(0);
    const fixed = await save(w, "registration", "Name", REGISTRATION, key);
    expect(fixed.version).toBe(1);
    expect(lines(w.tenantId)).toHaveLength(1);

    // Assign an unpublished form (the draft is not published yet), then a form whose answers go
    // somewhere else.
    expect(
      await failure(
        forms.assignForm(
          { target: REGISTRATION, idempotencyKey: idem(), formKey: "registration" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "not_found", stable: "forms_form_not_found" });
    await save(w, "enrol", "E", ENROLLMENT);
    await publish(w, "enrol");
    expect(
      await failure(
        forms.assignForm(
          { target: REGISTRATION, idempotencyKey: idem(), formKey: "enrol" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({
      code: "invalid_argument",
      stable: "forms_this_form_answers_go_somewhere_else",
    });
    expect((await forms.listForms({ authData: w.owner })).assignments).toEqual([]);
    expect(lines(w.tenantId, "form_definition.assigned")).toHaveLength(0);
    // Only the two saves and one publish were audited.
    expect(lines(w.tenantId)).toHaveLength(3);
  });

  it("O9 an unassign that changes nothing is still audited", async () => {
    const w = await world();
    const unassign = (k: string) =>
      forms.assignForm(
        { target: REGISTRATION, idempotencyKey: k, formKey: null },
        { authData: w.owner },
      );

    // Nothing is assigned: it succeeds, answers null, and records before null / after null.
    const k1 = idem();
    expect(await unassign(k1)).toEqual({ target: REGISTRATION, formKey: null });
    const first = lines(w.tenantId, "form_definition.assigned");
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      idempotencyKey: k1,
      target: { type: "form_definition", id: REGISTRATION },
    });
    expect(first[0]!.changes).toMatchObject([{ field: "formKey", before: null, after: null }]);

    // Assign, then unassign for real: the line carries the form that was removed.
    await save(w, "registration");
    await publish(w, "registration");
    await forms.assignForm(
      { target: REGISTRATION, idempotencyKey: idem(), formKey: "registration" },
      { authData: w.owner },
    );
    await unassign(idem());
    const all = lines(w.tenantId, "form_definition.assigned");
    expect(all).toHaveLength(3);
    expect(all[2]!.changes).toMatchObject([
      { field: "formKey", before: "registration", after: null },
    ]);
    expect((await forms.listForms({ authData: w.owner })).assignments).toEqual([]);
  });

  it("O10 a published form is open to any member, a draft never is", async () => {
    const w = await world();
    await save(w, "registration", "v1");
    // Still only a draft: not found for the renderer, even to a member who may read forms.
    expect(
      await failure(forms.getPublishedForm({ key: "registration" }, { authData: w.coach })),
    ).toMatchObject({ code: "not_found", stable: "forms_form_not_found" });
    await publish(w, "registration");
    await save(w, "registration", "v2");

    const latest = await forms.getPublishedForm({ key: "registration" }, { authData: w.coach });
    expect(latest).toMatchObject({ version: 1, status: "published" });
    await publish(w, "registration");
    const v2 = await forms.getPublishedForm({ key: "registration" }, { authData: w.coach });
    expect(v2.version).toBe(2);
    const v1 = await forms.getPublishedForm(
      { key: "registration", version: 1 },
      { authData: w.coach },
    );
    expect(v1.document.sections[0]!.fields[0]!.label).toEqual({ en: "v1" });
    expect(await failure(forms.getDraft({ key: "registration" }, { authData: w.coach }))).toEqual(
      denied("settings.tenant.view"),
    );
  });
});
