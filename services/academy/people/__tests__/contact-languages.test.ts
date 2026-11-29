import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { buildTestWorld, draft, type TestWorld } from "../testing";

/*
 * `contactLanguages` (internal, for notifications' email rendering): a guardian's chosen
 * language for this academy; users who aren't guardians here — or are, but in another academy —
 * are absent (tenant from AuthData only).
 */

let W: TestWorld;
let W2: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("plang");
  W2 = await buildTestWorld("plang2");
});

describe("people.contactLanguages", () => {
  it("answers the guardian's language, only inside the caller's academy", async () => {
    const a = await people.createAthlete(draft(W.teams.u10.id) as never, {
      authData: W.frontDesk,
    });
    const mona = a.guardians[0]!.userId;
    const stranger = newPublicId("user");
    const here = await people.contactLanguages(
      { userIds: [mona, stranger] },
      { authData: W.owner },
    );
    expect(here.languages).toEqual([{ userId: mona, language: "ar" }]);
    const elsewhere = await people.contactLanguages({ userIds: [mona] }, { authData: W2.owner });
    expect(elsewhere.languages).toEqual([]);
    expect(
      (await people.contactLanguages({ userIds: [] }, { authData: W.owner })).languages,
    ).toEqual([]);
  });
});
