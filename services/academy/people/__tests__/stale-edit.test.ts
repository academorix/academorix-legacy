import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { buildTestWorld, draft, idem, type TestWorld } from "../testing";

/*
 * Two staff edit one athlete from forms opened at the same time. The form used to send every
 * field it showed, so the second save put back the first editor's old values, the medical note
 * included. Now a save names the version its form loaded (a stale one is `aborted`) and only
 * the fields it names are written.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("athstale");
});

const create = async () => {
  const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  return r.athlete;
};

describe("athlete profile edit from a stale form", () => {
  it("the second editor is refused instead of reverting the first editor's medical note", async () => {
    const opened = await create();
    // Both forms opened here. Medical staff record a medical note.
    const a = await people.updateAthlete(
      {
        idempotencyKey: idem(),
        id: opened.id,
        patch: { medicalNotes: "Carries an inhaler" },
        expectedVersion: opened.version,
      },
      { authData: W.medicalEditor },
    );
    // The owner's form still shows the athlete as opened and sends everything it shows.
    expect(
      await code(
        people.updateAthlete(
          {
            idempotencyKey: idem(),
            id: opened.id,
            patch: {
              firstName: "Tarek",
              lastName: opened.lastName,
              dateOfBirth: opened.dateOfBirth,
              gender: opened.gender,
              medicalNotes: opened.medicalNotes,
            },
            expectedVersion: opened.version,
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("aborted");
    // Read as medical staff: the notes are theirs to read (ACA-2208), not the owner's.
    const now = (await people.getAthlete({ id: opened.id }, { authData: W.medical })).athlete;
    expect(now.medicalNotes).toBe("Carries an inhaler");
    expect(now.firstName).toBe(opened.firstName);
    expect(opened.version).toBe(0);
    expect(a.version).toBe(1);
    expect(now.version).toBe(1);
  });

  it("an edit that does not name the medical note leaves it alone", async () => {
    const opened = await create();
    const noted = await people.updateAthlete(
      {
        idempotencyKey: idem(),
        id: opened.id,
        patch: { medicalNotes: "Nut allergy" },
        expectedVersion: opened.version,
      },
      { authData: W.medicalEditor },
    );
    const renamed = await people.updateAthlete(
      {
        idempotencyKey: idem(),
        id: opened.id,
        patch: { firstName: "Tarek" },
        expectedVersion: noted.version,
      },
      { authData: W.owner },
    );
    expect(renamed.firstName).toBe("Tarek");
    // The owner's answer withholds the notes; they are still stored, as medical staff see.
    expect(renamed.medicalNotes).toBeNull();
    const stored = (await people.getAthlete({ id: opened.id }, { authData: W.medical })).athlete;
    expect(stored.medicalNotes).toBe("Nut allergy");
    expect(renamed.version).toBe(noted.version + 1);
  });

  it("a replay of the same save returns the first answer; nothing to change bumps nothing", async () => {
    const opened = await create();
    const req = {
      idempotencyKey: idem(),
      id: opened.id,
      patch: { gender: "female" },
      expectedVersion: opened.version,
    };
    const one = await people.updateAthlete(req, { authData: W.admin });
    const two = await people.updateAthlete(req, { authData: W.admin });
    expect(two).toEqual(one);
    const same = await people.updateAthlete(
      { idempotencyKey: idem(), id: opened.id, patch: {}, expectedVersion: one.version },
      { authData: W.admin },
    );
    expect(same.version).toBe(one.version);
  });
});
