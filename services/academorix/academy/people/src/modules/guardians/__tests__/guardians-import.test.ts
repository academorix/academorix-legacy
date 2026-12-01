import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { devInviteToken } from "../../family_invites/actions/invites.action";
import { buildTestWorld, draft, idem, type TestWorld } from "../../../__tests__/testing";

/*
 * Guardian CSV import (guardians-import.ts, row 12.28): dry run links nothing, a commit links
 * the valid rows once (same key = same answer), a retry with a new key reads them as already
 * linked, and a coach without guardians.manage is refused.
 */

let W: TestWorld;
let athleteId: string;
let csv: string;

beforeAll(async () => {
  W = await buildTestWorld("gimp");
  const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  athleteId = r.athlete.id;
  csv = [
    "athlete,first_name,last_name,email,relationship,primary",
    `${athleteId},Khalid,Nasser,khalid.${idem()}@example.com,father,no`,
    "Nobody Here,Rana,Nasser,rana@example.com,mother,",
  ].join("\n");
});

const run = (dryRun: boolean, idempotencyKey = idem(), authData = W.frontDesk) =>
  people.importGuardians({ idempotencyKey, csv, dryRun }, { authData });

describe("importGuardians", () => {
  it("dry run reports rows and links nothing", async () => {
    const r = await run(true);
    expect([r.valid, r.invalid, r.created.length]).toEqual([1, 1, 0]);
    expect(r.rows[1]!.errors[0]!.field).toBe("athlete");
    const d = await people.getAthlete({ id: athleteId }, { authData: W.owner });
    expect(d.guardians.map((g) => g.user.firstName)).toEqual(["Mona"]);
  });

  it("links the valid rows once and a retry reads them as linked", async () => {
    const key = idem();
    const first = await run(false, key);
    expect(first.created).toHaveLength(1);
    expect(await run(false, key)).toEqual(first);
    const d = await people.getAthlete({ id: athleteId }, { authData: W.owner });
    expect(d.guardians.map((g) => [g.user.firstName, g.relationship, g.isPrimary])).toEqual([
      ["Mona", "mother", true],
      ["Khalid", "father", false],
    ]);
    expect((await run(true)).valid).toBe(0);
  });

  it("refuses a caller who can't manage guardians", async () => {
    await expect(run(true, idem(), W.coach)).rejects.toMatchObject({
      code: "permission_denied",
    });
  });
});

describe("importGuardians with the invites held (backlog J6)", () => {
  const address = () => `held.${idem()}@example.com`;

  it("creates the link pending with no email; send-held releases it with a fresh link", async () => {
    const child = await people.createAthlete(draft(W.teams.u10.id) as never, {
      authData: W.frontDesk,
    });
    const held = await people.importGuardians(
      {
        idempotencyKey: idem(),
        dryRun: false,
        holdInvites: true,
        csv: `athlete,first_name,last_name,email,relationship\n${child.athlete.id},Huda,Saleh,${address()},mother`,
      },
      { authData: W.frontDesk },
    );
    expect(held.created).toHaveLength(1);
    const userId = held.created[0]!.split(":")[1]!;
    const before = await people.athleteInvites(
      { athleteId: child.athlete.id },
      { authData: W.frontDesk },
    );
    const state = before.guardians.find((g) => g.userId === userId)!;
    expect(state.linkStatus).toBe("pending_claim");
    expect(state.invite?.status).toBe("held");
    // Nothing to claim yet: the family sees no invite and no link was ever minted.
    expect(
      (await people.myFamilyInvites({ authData: W.guardianAuth(userId) })).invites.filter(
        (i) => i.tenantId === W.tenantId,
      ),
    ).toEqual([]);
    expect(devInviteToken(state.invite!.id)).toBeNull();

    // A coach manages no guardians: refused before anything is sent.
    await expect(
      people.sendHeldFamilyInvites({ idempotencyKey: idem() }, { authData: W.coach }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const key = idem();
    const req = { idempotencyKey: key, athleteIds: [child.athlete.id] };
    const sent = await people.sendHeldFamilyInvites(req, { authData: W.frontDesk });
    expect(sent).toEqual({ sent: 1, remaining: 0 });
    expect(await people.sendHeldFamilyInvites(req, { authData: W.frontDesk })).toEqual(sent);
    const after = await people.athleteInvites(
      { athleteId: child.athlete.id },
      { authData: W.frontDesk },
    );
    expect(after.guardians.find((g) => g.userId === userId)!.invite?.status).toBe("sent");
    const token = devInviteToken(state.invite!.id)!;
    expect((await people.previewFamilyInvite({ token })).inviteId).toBe(state.invite!.id);
  });

  it("without the switch the invite is sent as before", async () => {
    const child = await people.createAthlete(draft(W.teams.u10.id) as never, {
      authData: W.frontDesk,
    });
    const r = await people.importGuardians(
      {
        idempotencyKey: idem(),
        dryRun: false,
        csv: `athlete,first_name,last_name,email,relationship\n${child.athlete.id},Noor,Saleh,${address()},mother`,
      },
      { authData: W.frontDesk },
    );
    const userId = r.created[0]!.split(":")[1]!;
    const state = await people.athleteInvites(
      { athleteId: child.athlete.id },
      { authData: W.frontDesk },
    );
    expect(state.guardians.find((g) => g.userId === userId)!.invite?.status).toBe("sent");
  });
});
