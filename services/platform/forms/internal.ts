import { withTenant } from "@academorix/db";
import type { StoredForm } from "@academorix/forms/stored";
import { api, APIError } from "encore.dev/api";

import { coded, guard, withCode } from "../../lib/errors";
import { checkKey, checkTarget, versionWire } from "./definitions";
import { checkAnswers } from "./domain";
import { FormAssignmentRow, FormDefinitionRow } from "./entities";
import { getOrm } from "./orm";
import type { CheckSubmissionRequest, FormVersionWire } from "./wire";

/*
 * The two internal endpoints of the forms service, for the target's owner (people for
 * registrations). Written by hand and listed under `handWritten` in service.declaration.ts: the
 * caller is a service that passes the tenant it already resolved in the body, there is no session.
 */

/**
 * The published form a target asks right now (its latest version), or null. Internal: the
 * target's owner passes the tenant it already resolved (a public registration link has no
 * session); nothing here is reachable from outside.
 */
export const formForTarget = api(
  { expose: false, method: "POST", path: "/internal/forms/for-target" },
  async (req: { tenantId: string; target: string }): Promise<{ form: FormVersionWire | null }> =>
    guard(async () => {
      checkTarget(req.target);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const as = await em.findOne(FormAssignmentRow, { target: req.target });
        if (!as) return { form: null };
        const r = await em.findOne(
          FormDefinitionRow,
          { formKey: as.formKey, kind: "form", status: "published" },
          { orderBy: { version: "desc" } },
        );
        return { form: r ? versionWire(r) : null };
      });
    }),
);

/**
 * Validate answers against a published version of the form assigned to `target` (any published
 * version of it, so a family who opened v1 before v2 went out can still send). Answers the
 * cleaned values to store with the key and version; invalid_argument with field details when not.
 */
export const checkSubmission = api(
  { expose: false, method: "POST", path: "/internal/forms/check-submission" },
  async (req: CheckSubmissionRequest): Promise<{ answers: Record<string, unknown> }> =>
    guard(async () => {
      checkTarget(req.target);
      checkKey(req.key);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const as = await em.findOne(FormAssignmentRow, { target: req.target });
        if (!as || as.formKey !== req.key)
          throw coded.failedPrecondition(
            "forms_academy_changed_its_questions_reload",
            "The academy changed its questions. Reload and try again.",
          );
        const r = await em.findOne(FormDefinitionRow, {
          formKey: req.key,
          kind: "form",
          version: req.version,
          status: "published",
        });
        if (!r)
          throw coded.failedPrecondition(
            "forms_academy_changed_its_questions_reload",
            "The academy changed its questions. Reload and try again.",
          );
        const out = checkAnswers(r.document as StoredForm, req.answers);
        if (!out.ok)
          throw withCode(
            APIError.invalidArgument(out.errors[0]!.message).withDetails({
              fields: out.errors,
            }),
            "forms_invalid_argument",
          );
        return { answers: out.answers };
      });
    }),
);
