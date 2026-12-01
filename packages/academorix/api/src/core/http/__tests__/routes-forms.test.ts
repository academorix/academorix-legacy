import { describe, expect, it, vi } from "vitest";

import type { FormDocument } from "#core/platform/forms";
import type { RouteContext } from "../routes";
import { FORMS_ROUTES } from "../routes-forms";

const document: FormDocument = {
  format: 1,
  key: "registration",
  version: 1,
  title: { en: "Registration" },
  sections: [
    {
      id: "main",
      title: { en: "About you" },
      fields: [{ key: "name", kind: "text", label: { en: "Name" }, required: true }],
    },
  ],
  submit: { target: "people.registration" },
};
const row = {
  id: "fdf_1",
  key: "registration",
  version: 1,
  status: "draft",
  document,
  updatedAt: "2026-10-23T00:00:00Z",
  publishedAt: null,
};

function ctx() {
  const forms = {
    listForms: vi.fn(async () => ({ items: [] })),
    getDraft: vi.fn(async () => row),
    saveDraft: vi.fn(async () => row),
    publishForm: vi.fn(async () => ({ ...row, status: "published" })),
    getPublishedForm: vi.fn(async () => ({ ...row, status: "published" })),
    discardDraft: vi.fn(async () => ({ key: "registration", version: 2 })),
    assignForm: vi.fn(async () => ({ target: "people.registration", formKey: null })),
  };
  const c = {
    enc: { forms },
    now: () => 0,
    tenancyChanged: () => undefined,
  } as unknown as RouteContext;
  return { c, forms };
}

describe("forms routes (row 12.37)", () => {
  it("saveFormDraft: the key goes in the path; the body carries the key header and document only", async () => {
    const { c, forms } = ctx();
    await FORMS_ROUTES.saveFormDraft!.impl(c)({
      key: "registration",
      idempotencyKey: "k1",
      document,
    });
    expect(forms.saveDraft).toHaveBeenCalledWith("registration", {
      idempotencyKey: "k1",
      document,
    });
  });

  it("publishForm: forwards the idempotency key", async () => {
    const { c, forms } = ctx();
    const r = await FORMS_ROUTES.publishForm!.impl(c)({
      key: "registration",
      idempotencyKey: "k2",
    });
    expect(forms.publishForm).toHaveBeenCalledWith("registration", { idempotencyKey: "k2" });
    expect(r.status).toBe("published");
  });

  it("publishedForm: sends a version only when one is asked for", async () => {
    const { c, forms } = ctx();
    await FORMS_ROUTES.publishedForm!.impl(c)({ key: "registration" });
    await FORMS_ROUTES.publishedForm!.impl(c)({ key: "registration", version: 1 });
    expect(forms.getPublishedForm).toHaveBeenNthCalledWith(1, "registration", {});
    expect(forms.getPublishedForm).toHaveBeenNthCalledWith(2, "registration", { version: 1 });
  });

  it("formDraft and forms: plain reads", async () => {
    const { c, forms } = ctx();
    await FORMS_ROUTES.formDraft!.impl(c)("registration");
    await FORMS_ROUTES.forms!.impl(c)();
    expect(forms.getDraft).toHaveBeenCalledWith("registration");
    expect(forms.listForms).toHaveBeenCalled();
  });

  it("discardFormDraft and assignForm: key / target in the path, the rest in header and body", async () => {
    const { c, forms } = ctx();
    await FORMS_ROUTES.discardFormDraft!.impl(c)({ key: "registration", idempotencyKey: "k2" });
    expect(forms.discardDraft).toHaveBeenCalledWith("registration", { idempotencyKey: "k2" });
    await FORMS_ROUTES.assignForm!.impl(c)({
      target: "people.registration",
      formKey: null,
      idempotencyKey: "k3",
    });
    expect(forms.assignForm).toHaveBeenCalledWith("people.registration", {
      idempotencyKey: "k3",
      formKey: null,
    });
  });
});
