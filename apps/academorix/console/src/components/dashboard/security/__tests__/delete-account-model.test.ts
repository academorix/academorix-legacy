import assert from "node:assert/strict";
import test from "node:test";

import {
  OWNER_DELETION_REFUSED,
  deletionRefusal,
  deletionWordMatches,
} from "../delete-account-model.ts";

/*
 * ACA-2557 (Legal v2.2 T10): the console's "Delete account". The word confirms only when it is
 * DELETE (or the field's own word in this language), and identity's owner and operator refusals
 * are paths the card shows, never a failure toast.
 */

test("DELETE or the field's own word confirms; anything else does not", () => {
  assert.equal(deletionWordMatches("DELETE", "DELETE"), true);
  assert.equal(deletionWordMatches("  delete ", "DELETE"), true);
  assert.equal(deletionWordMatches("حذف", "حذف"), true);
  assert.equal(deletionWordMatches("удалить", "УДАЛИТЬ"), true);
  assert.equal(deletionWordMatches("DELETE", "УДАЛИТЬ"), true);
  for (const typed of ["", "DELET", "DELETE ME", "yes", "удалить"])
    assert.equal(deletionWordMatches(typed, "DELETE"), false, typed);
  // An empty localized word never makes an empty field match.
  assert.equal(deletionWordMatches("", ""), false);
});

test("the owner refusal and the operator refusal are paths, not failures", () => {
  assert.equal(
    deletionRefusal({ code: "failed_precondition", message: OWNER_DELETION_REFUSED }),
    "owner",
  );
  assert.equal(
    deletionRefusal({
      code: "permission_denied",
      message: "confirm it's you first: sign in again with your authenticator or passkey",
    }),
    "operator",
  );
  for (const e of [
    { code: "failed_precondition", message: "something else" },
    { code: "permission_denied", message: "not allowed" },
    { code: "unavailable", message: OWNER_DELETION_REFUSED },
    new Error("network"),
    null,
    "failed_precondition",
  ])
    assert.equal(deletionRefusal(e), null);
});
